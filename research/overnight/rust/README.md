# Timestamp kernel

The Rust source implements the prior-close rule from `research/offline/quote_replay.py` over signed 64-bit timestamps and optional integer prices. It reads synthetic cases on stdin and emits one price, `none`, or `error` per line. It is deliberately outside the live scoring path. The fixture parser expects well-formed input. Never use it as the network protocol.

From the repository root, run these commands with an installed Rust compiler.

```powershell
rustc --edition=2021 -C opt-level=3 research/overnight/rust/prior_close.rs -o "$env:TEMP/sigil-prior.exe"
rustc --edition=2021 --test research/overnight/rust/prior_close.rs -o "$env:TEMP/sigil-prior-test.exe"
& "$env:TEMP/sigil-prior-test.exe"
& "$env:TEMP/sigil-prior.exe" --bench
```

The benchmark prints elapsed nanoseconds followed by a checksum. It omits transport and serialization. Compare end-to-end batch time and memory with a one-pass Python reference before adopting. The December 22 local rebuild matched all 4,180 retained Python outcomes from the prior shift. The oracle and batch live outside this tree. The tests below make core cases runnable independently.
