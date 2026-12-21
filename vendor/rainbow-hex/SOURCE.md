# rainbow-hex 1.1

- Source: https://github.com/jwildfire/rainbow-hex, version 1.1 (the version named at the top of `rainbow-hex.css`), commit c68361e42652371bf28d3130cd576eb4439d3a05. The same files, at the same commit, as sim.data's site carries.
- License: MIT, in `LICENSE` beside this file.
- Files copied unchanged: `rainbow-hex.css`, `rainbow-hex-tokens.css`, `hex-mark.svg`, `LICENSE`.
- Not copied: the Google Fonts link the upstream README suggests. The homepage's content security policy allows fonts from the site itself only (`font-src 'self'`), so the three typefaces are served from `../fonts/` (see `../fonts/SOURCE.md`). Nothing else from the upstream repository (its sample page, `hex-tile.svg`, `rainbow-hex-tokens.json`) is copied.
- Used by, in this repository: `index.html` links `rainbow-hex.css` for its components (`.card` for the view cards, `.btn` for "Open the demo", `.callout` for the note, `ul.hexlist` for the links at the end); `index.css` imports `rainbow-hex-tokens.css` (colours and type only). `hex-mark.svg` is the mark beside the name in the header and the tab icon. The faded honeycomb band in the header is drawn by `index.css` from the tokens' `--spec` and `--hexfield`. The demo page does not use these files.
- `test/vendor.test.js` checks that the files match the table below.

## Bytes and sha256

| File | Bytes | sha256 |
|---|---|---|
| rainbow-hex.css | 14473 | 18173f52ca5ed339bd4475b8967cb0520ea557b9b246b2544c9c858b8f1764e0 |
| rainbow-hex-tokens.css | 3302 | ca967274761259b2d6df3da6b2e126430dc559971d746e7cb43f4e2fae5cec93 |
| hex-mark.svg | 761 | 3d9fa6f5fd8f87dea81d19a99a7fa8cefcaa3e6ef3318f2df4f5728e79ed7cdf |
| LICENSE | 1072 | 7c5a3e1a9f814e6b9bd0aca297efe90d692e2e855df5aa9b8b406cc054f0dd95 |
