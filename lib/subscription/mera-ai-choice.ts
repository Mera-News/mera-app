// Whether the reader's stored Mera AI switch (`mera_ai_off`) has been read in this process. Until it has,
// nothing may reach a model (lib/app-host.ts): the reader may have switched Mera AI off. Its own file,
// with no import, so the test setup can set it without loading a store.
export const meraAiChoice = { read: false };
