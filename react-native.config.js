const path = require('node:path');

module.exports = {
  project: {
    android: {},
    ios: {},
  },
  dependencies: {
    // Whisper's package exports do not expose package.json to the RN CLI resolver.
    'whisper.rn': { root: path.dirname(path.join(require.resolve('whisper.rn/index'), '../../../package.json')) },
  },
};
