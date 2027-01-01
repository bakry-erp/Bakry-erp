# Bundled local AI engine

The HF55 Windows installers include a local llama.cpp runtime and the DigitalAhmed V3 Q4_K_M Arabic model. They are packaged during the release build and included in the installer; the application does not download either component after installation.

## Supported Windows targets

- Windows 10/11 x64: static CPU runtime.
- Windows 10/11 x86: static 32-bit CPU runtime.
- Windows 7 x64: Windows 7-compatible static CPU runtime.
- Windows 7 x86: shared static 32-bit CPU runtime.

The application selects the runtime that matches the current Windows version and process architecture. It checks the runtime manifest, PE architecture and SHA-256 before accepting the packaged runner. A low-memory device may use the built-in lightweight fallback rather than loading a model it cannot safely run.

## Offline and data protection

The engine and model run locally. No external API or subscription is required and no model is downloaded at first launch. Customer, invoice, installment and treasury figures must come from the authorized local SQLite query layer; the language model is not a source of financial figures and cannot commit financial changes.

The generated EXE/runtime and GGUF binaries are release assets and are not stored as ordinary source files in this repository. The full-project ZIP includes the tracked project source and generated offline frontend bundle; the Windows installers include the runtime and model.
