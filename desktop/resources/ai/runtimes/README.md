# Optional external llama.cpp runtime

This directory intentionally contains no bundled llama.cpp executables, DLLs, shared libraries, or GGUF models.

Bakry AI starts in its built-in offline rules mode and does not require a language model.
If a user chooses the optional model engine, they must select a compatible llama.cpp runner
and GGUF model from a location on their own computer. The selected paths are stored in the
user's local application data. Nothing is downloaded automatically.

For Windows, select a runner together with all of its matching dependency DLL files in the
same external runtime directory. The ERP falls back to rules mode if the selected runtime
cannot be loaded or launched.
