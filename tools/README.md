# What makes the PDFs

- `tectonic` (`tectonic.exe` on Windows) is [Tectonic](https://github.com/tectonic-typesetting/tectonic) 0.17.0, MIT
  licence. It isn't in git: `npm run get-tectonic` downloads it from its official release and checks its fingerprint.
- `latex.zip` holds the fonts and LaTeX packages the CV and the letter use, unchanged, from the TeX Live copy Tectonic
  serves. Most are under the LaTeX Project Public License, the TeX Gyre and Latin Modern fonts under the GUST Font
  License, and each file names its own. `scripts/make-latex-zip.ts` makes it again.
