import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
                   completionHandler: @escaping () -> Void) {
    if identifier == ModelDownloads.identifier {
      ModelDownloads.shared.resumeEvents(completionHandler)
    } else {
      completionHandler()
    }
  }

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // Verdant's database, attachments, and downloaded models live here.
    if var documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
      do {
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try documents.setResourceValues(values)
      } catch {
        NSLog("Verdant backup exclusion failed: %@", String(describing: error))
      }
    }
    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    window = UIWindow(frame: UIScreen.main.bounds)

    var initialProperties: [String: Any]?
#if DEBUG
    if ProcessInfo.processInfo.arguments.contains("-VerdantFixture") {
      initialProperties = ["debugFixture": true]
    }
#endif
    factory.startReactNative(
      withModuleName: "LocalAi",
      in: window,
      initialProperties: initialProperties,
      launchOptions: launchOptions
    )

    return true
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
#if targetEnvironment(simulator)
    if ProcessInfo.processInfo.arguments.contains("-VerdantEmbedded"),
       let bundle = Bundle.main.url(forResource: "main", withExtension: "jsbundle") {
      return bundle
    }
#endif
    return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}
