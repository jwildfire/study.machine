# Self-hosted fonts

Latin subsets, copied unchanged from the Fontsource npm packages (version 5.3.0 of each), by way of sim.data's site, which carries the same files. Each is under the SIL Open Font License 1.1; the license text is beside the files.

Only the faces the homepage uses are here, declared in `index.css`: Instrument Sans for the text, Instrument Serif regular for the name, the headings and the view names, and IBM Plex Mono medium for "Open the demo". These are the typefaces rainbow-hex assigns (`--sans`, `--serif`, `--mono`).

| File | Typeface | Package | License file |
|---|---|---|---|
| instrument-sans-latin-wght-normal.woff2 | Instrument Sans, variable weight 400 to 700 | @fontsource-variable/instrument-sans 5.3.0 | LICENSE-instrument-sans.txt |
| instrument-serif-latin-400-normal.woff2 | Instrument Serif regular | @fontsource/instrument-serif 5.3.0 | LICENSE-instrument-serif.txt |
| ibm-plex-mono-latin-500-normal.woff2 | IBM Plex Mono medium | @fontsource/ibm-plex-mono 5.3.0 | LICENSE-ibm-plex-mono.txt |

Not copied: sim.data's Instrument Serif italic and IBM Plex Mono regular, which this page does not use.

## Bytes and sha256

Byte for byte the files sim.data's site carries in `site/vendor/fonts/`, which were copied from the installed npm packages named above (from the npm registry, version 5.3.0 each); not from a system font folder. `test/vendor.test.js` checks that the files match this table.

| File | Bytes | sha256 |
|---|---|---|
| ibm-plex-mono-latin-500-normal.woff2 | 14888 | 01d285447409c8a588692162439a038b8cbd7871309ee20267b0d2d91c6e8e22 |
| instrument-sans-latin-wght-normal.woff2 | 30092 | 2ee17598a98d8a59e4df8152d015bec9ab8e4d5672cc0ab42bef806b568e3971 |
| instrument-serif-latin-400-normal.woff2 | 21032 | 5eb09b5ac0e28b67c2f041c8ba6d244604ca0c0980d65912ab2d47fed84ddc31 |
| LICENSE-ibm-plex-mono.txt | 5299 | 23b0a9d0c6d3f140a0b77e483c5cfa6bba574325ef5cb189ed9f2fec4884533f |
| LICENSE-instrument-sans.txt | 4538 | c27a3c53c3beed7f5c26853afa15991478ff7145d3754a36b0382f84e10c0d03 |
| LICENSE-instrument-serif.txt | 4532 | b6106a757902d2d412e09d94dc4a226fe3da80485208a98003969f1b8b6b1d74 |
