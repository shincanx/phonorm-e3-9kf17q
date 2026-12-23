# Low-Startup Byte E.164 Normalizer

[![make.fun · u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/shincanx/phonorm-e3-9kf17q/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/shincanx/phonorm-e3-9kf17q/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)

Entry for the make.fun bounty
[Fastest Phone Normalizer](https://make.fun/c/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984).


`main.ts` is a one-line import; all work lives in `run.mjs`, plain
JavaScript that Node parses directly without type stripping. The program
reads the single file in `/input`, scans it once as bytes, and writes the
answers to `/output`: one E.164 number or `INVALID` per input line,
following the bounty's seven normalization steps and its table of 46
calling codes.

Design notes:

- One pass over the input bytes; no line splitting, no per-line strings,
  no regular expressions, no objects per number.
- Non-digit bytes are classified by a 128-entry table (noise, `+`,
  extension start, bad); digits collect into a small reusable scratch.
- The extension tail (`x`, `ext`, `ext.`, `extension`, `#`, 1–6 digits)
  is validated by a small lookahead parser and dropped.
- The 46 calling codes are packed into integers: a mask of allowed
  national lengths plus flags for trunk-0 dropping, Italy's kept leading
  0, and the North American first-digit rule.
- Three small functions (extension check, digit decision, byte scan)
  keep optimizing-compiler cost low in a short-lived timed process.
- Answers are assembled in one preallocated buffer, written once.
