import CryptoKit
import Foundation

final class ModelDownloads: NSObject, URLSessionDownloadDelegate {
  static let identifier = "com.verdant.localai.model-downloads"
  static let shared = ModelDownloads()

  private struct Asset: Codable, Equatable {
    let name: String
    let url: URL
    let bytes: Int64
    let sha256: String
  }

  private struct Job: Codable {
    let asset: Asset
    let token: String
    var phase: String
    var bytes: Int64
    var message: String?
  }

  private let queue = DispatchQueue(label: "com.verdant.localai.downloads", qos: .utility)
  private let files = FileManager.default
  private var stopping = Set<String>()
  private var started: Job?
  private var backgroundCompletion: (() -> Void)?
  private lazy var session: URLSession = {
    let configuration = URLSessionConfiguration.background(withIdentifier: Self.identifier)
    configuration.sessionSendsLaunchEvents = true
    configuration.allowsCellularAccess = false
    configuration.httpShouldSetCookies = false
    configuration.urlCredentialStorage = nil
    configuration.timeoutIntervalForResource = 24 * 60 * 60
    let delegateQueue = OperationQueue()
    delegateQueue.maxConcurrentOperationCount = 1
    return URLSession(configuration: configuration, delegate: self, delegateQueue: delegateQueue)
  }()

  private var models: URL {
    files.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("models", isDirectory: true)
  }

  private func metadata(_ name: String, _ suffix: String) -> URL {
    models.appendingPathComponent(".\(name).background.\(suffix)")
  }

  private func validName(_ name: String) -> Bool {
    name.range(of: #"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}\.(gguf|bin)$"#, options: .regularExpression) != nil
  }

  private func error(_ message: String) -> NSError {
    NSError(domain: "VerdantModelDownload", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
  }

  private func load(_ name: String) -> Job? {
    guard let data = try? Data(contentsOf: metadata(name, "json")),
          let job = try? JSONDecoder().decode(Job.self, from: data),
          job.asset.name == name else { return nil }
    return job
  }

  private func store(_ job: Job) throws {
    try JSONEncoder().encode(job).write(to: metadata(job.asset.name, "json"), options: .atomic)
  }

  private func removeIfPresent(_ url: URL) throws {
    if files.fileExists(atPath: url.path) { try files.removeItem(at: url) }
  }

  private func withTasks(_ body: @escaping ([URLSessionDownloadTask]) -> Void) {
    queue.async {
      self.session.getAllTasks { tasks in
        self.queue.async { body(tasks.compactMap { $0 as? URLSessionDownloadTask }) }
      }
    }
  }

  private func job(for task: URLSessionTask) -> Job? {
    guard let description = task.taskDescription,
          let separator = description.firstIndex(of: ":") else { return nil }
    let name = String(description[..<separator])
    let token = String(description[description.index(after: separator)...])
    guard validName(name), !stopping.contains(token), let job = load(name),
          job.token == token, job.phase == "running" else { return nil }
    return job
  }

  func start(name: String, address: String, bytes: Int64, sha256: String, completion: @escaping (Error?) -> Void) {
    guard validName(name), let url = URL(string: address), url.scheme == "https", url.host == "huggingface.co",
          url.user == nil, url.password == nil, url.port == nil, bytes > 0,
          sha256.range(of: #"^[0-9a-fA-F]{64}$"#, options: .regularExpression) != nil else {
      completion(error("Invalid model download.")); return
    }
    let asset = Asset(name: name, url: url, bytes: bytes, sha256: sha256.lowercased())
    withTasks { tasks in
      do {
        let existing = self.started ?? tasks.compactMap { self.job(for: $0) }.first
        if let existing = existing {
          guard existing.asset == asset else { throw self.error("Another model is downloading.") }
          completion(nil)
          return
        }
        guard self.stopping.isEmpty else { throw self.error("Wait for the current download to stop.") }
        try self.files.createDirectory(at: self.models, withIntermediateDirectories: true)
        let previous = self.load(name)
        let resumePath = self.metadata(name, "resume")
        try self.removeIfPresent(self.metadata(name, "incoming"))
        let resume = previous?.asset == asset && previous?.phase != "running" ? try? Data(contentsOf: resumePath) : nil
        let free = try self.models.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
          .volumeAvailableCapacityForImportantUsage
        guard free.map({ $0 >= max(0, bytes - (resume == nil ? 0 : previous?.bytes ?? 0)) }) != false else {
          throw self.error("Not enough free storage to finish this download.")
        }
        var request = URLRequest(url: url)
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        let task = resume.map { self.session.downloadTask(withResumeData: $0) } ?? self.session.downloadTask(with: request)
        let job = Job(asset: asset, token: UUID().uuidString, phase: "running",
                      bytes: resume == nil ? 0 : previous?.bytes ?? 0, message: nil)
        do {
          task.taskDescription = "\(name):\(job.token)"
          try self.store(job)
          try? self.removeIfPresent(resumePath)
          self.started = job
          task.resume()
        } catch {
          task.cancel()
          throw error
        }
        completion(nil)
      } catch { completion(error) }
    }
  }

  func status(name: String, completion: @escaping ([String: Any]?) -> Void) {
    guard validName(name) else { completion(nil); return }
    withTasks { tasks in
      guard let job = self.load(name) else { completion(nil); return }
      let task = tasks.first { $0.taskDescription == "\(name):\(job.token)" }
      let interrupted = job.phase == "running" && task == nil && !self.stopping.contains(job.token)
      var result: [String: Any] = [
        "phase": interrupted ? "interrupted" : job.phase,
        "bytes": min(job.asset.bytes, max(job.bytes, task?.countOfBytesReceived ?? 0)),
        "sha256": job.asset.sha256,
      ]
      result["message"] = job.message
      completion(result)
    }
  }

  func stop(name: String, discard: Bool, completion: @escaping (Error?) -> Void) {
    guard validName(name) else { completion(error("Invalid model filename.")); return }
    withTasks { tasks in
      guard let job = self.load(name) else { completion(nil); return }
      let task = tasks.first { $0.taskDescription == "\(name):\(job.token)" }
      let resumePath = self.metadata(name, "resume")
      if self.stopping.contains(job.token) {
        completion(self.error("Wait for the current download to pause.")); return
      }
      if discard {
        do {
          try self.removeIfPresent(resumePath)
          try self.removeIfPresent(self.metadata(name, "json"))
          if self.started?.token == job.token { self.started = nil }
          task?.cancel()
          completion(nil)
        } catch { completion(error) }
        return
      }
      guard job.phase == "running", let task = task else { completion(nil); return }
      self.stopping.insert(job.token)
      task.cancel { resume in
        self.queue.async {
          defer {
            self.stopping.remove(job.token)
            if self.started?.token == job.token { self.started = nil }
          }
          do {
            if let resume = resume { try resume.write(to: resumePath, options: .atomic) }
            var paused = job
            paused.phase = "paused"
            paused.bytes = resume == nil ? 0 : max(job.bytes, task.countOfBytesReceived)
            try self.store(paused)
            completion(nil)
          } catch { completion(error) }
        }
      }
    }
  }

  func resumeEvents(_ completion: @escaping () -> Void) {
    queue.async {
      self.backgroundCompletion = completion
      _ = self.session
    }
  }

  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    queue.async {
      guard let completion = self.backgroundCompletion else { return }
      self.backgroundCompletion = nil
      DispatchQueue.main.async(execute: completion)
    }
  }

  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
    queue.sync {
      guard var job = job(for: downloadTask) else { return }
      defer { if started?.token == job.token { started = nil } }
      let staging = metadata(job.asset.name, "incoming")
      defer { try? removeIfPresent(staging) }
      do {
        guard let response = downloadTask.response as? HTTPURLResponse,
              [200, 206].contains(response.statusCode) else { throw error("The model server returned an error.") }
        try removeIfPresent(staging)
        try files.moveItem(at: location, to: staging)
        guard Int64(try staging.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0) == job.asset.bytes,
              try checksum(staging) == job.asset.sha256 else {
          throw error("Downloaded file failed its integrity check. Please retry.")
        }
        let destination = models.appendingPathComponent(job.asset.name)
        if files.fileExists(atPath: destination.path) {
          _ = try files.replaceItemAt(destination, withItemAt: staging)
        } else {
          try files.moveItem(at: staging, to: destination)
        }
        job.phase = "installed"
        job.bytes = job.asset.bytes
      } catch {
        job.phase = "failed"
        job.bytes = 0
        job.message = error.localizedDescription
      }
      try? store(job)
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError failure: Error?) {
    guard let failure = failure as NSError? else { return }
    queue.async {
      guard var job = self.job(for: task) else { return }
      defer { if self.started?.token == job.token { self.started = nil } }
      job.phase = "failed"
      job.message = failure.localizedDescription
      job.bytes = 0
      if let resume = failure.userInfo[NSURLSessionDownloadTaskResumeData] as? Data,
         (try? resume.write(to: self.metadata(job.asset.name, "resume"), options: .atomic)) != nil {
        job.bytes = max(0, task.countOfBytesReceived)
      }
      try? self.store(job)
    }
  }

  private func checksum(_ url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var hash = SHA256()
    while let data = try handle.read(upToCount: 1024 * 1024), !data.isEmpty { hash.update(data: data) }
    return hash.finalize().map { String(format: "%02x", $0) }.joined()
  }
}
