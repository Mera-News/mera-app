// Skia, loaded only when the welcome page asks for this file. In a release build Metro reports an error
// thrown by a lazily required module as fatal, unless that module is itself required while another one
// loads: so the try lives here, at the top of a file, and not at the place that calls require.
import type WelcomeCanvas from './WelcomeCanvas';

let loaded: typeof WelcomeCanvas | null = null;
try {
    loaded = (require('./WelcomeCanvas') as { default: typeof WelcomeCanvas }).default;
} catch {
    // A binary without the native module, or one where it does not start: the page shows its still picture.
}
export default loaded;
