# Third-Party Notices & Licensing

The `@gehdoc/svg-to-video` source code is licensed under the **MIT License** (see [LICENSE](./LICENSE)).

When distributed as a Docker image (`gehdoc/svg-to-video`) or installed with optional binary packages, third-party components under separate open-source licenses are included or downloaded as detailed below.

---

## 1. Static FFmpeg & FFprobe in Docker (`mwader/static-ffmpeg`)

- **Component**: `/usr/local/bin/ffmpeg` and `/usr/local/bin/ffprobe`
- **Source Image**: `mwader/static-ffmpeg` — the exact version tag and immutable `@sha256` digest are pinned on the `FROM mwader/static-ffmpeg:... AS ffmpeg` line in `Dockerfile`. For a released image or npm version `X.Y.Z` (see `version` in [package.json](./package.json)), inspect `https://github.com/GehDoc/svg-to-video/blob/v<X.Y.Z>/Dockerfile` (or [Dockerfile on `main`](https://github.com/GehDoc/svg-to-video/blob/main/Dockerfile) for development builds).
- **Upstream Build Recipe**: [`wader/static-ffmpeg`](https://github.com/wader/static-ffmpeg) (match the tag pinned in `Dockerfile`)
- **License**: **GNU General Public License v3.0 or later (GPLv3)**
- **Why GPLv3 Applies**: `svg-to-video`'s MP4, opaque MKV, and opaque MOV generators require `libx264` (`-c:v libx264`). Because `x264` is GPL-licensed, static FFmpeg binaries built with `--enable-gpl --enable-version3` (and external libraries such as `libx264`, `libx265`, etc.) are distributed under **GPLv3** rather than LGPL.
- **License Text**:
  - Inside the Docker container: `/app/THIRD_PARTY_GPL-3.0.txt` and `/usr/share/common-licenses/GPL-3`
  - Online: <https://www.gnu.org/licenses/gpl-3.0.txt>
- **Inspect Exact Build & Codec Configuration** (replace `<tag>` with the container tag, e.g. `latest` or `X.Y.Z`):
  ```bash
  docker run --rm --entrypoint ffmpeg gehdoc/svg-to-video:<tag> -version
  docker run --rm --entrypoint ffmpeg gehdoc/svg-to-video:<tag> -buildconf
  ```
- **Corresponding Source & GPLv3 Section 6(b) Written Offer**:
  - **Upstream Repositories**:
    - Static build scripts, library versions & SHA-256 checksums: <https://github.com/wader/static-ffmpeg>
    - Upstream FFmpeg source archives: <https://ffmpeg.org/download.html>
  - **Written Offer (GPLv3 Section 6(b))**: In accordance with Section 6(b) of the GNU General Public License v3.0, the maintainer offers to provide anyone who possesses the object code (or any third party), for a period of at least three (3) years from the date of distribution of any `gehdoc/svg-to-video` container image, a complete machine-readable copy of the Corresponding Source code for the `ffmpeg` and `ffprobe` binaries (and their statically linked libraries) shipped in that image—either on a durable physical medium customarily used for software interchange (for no more than the reasonable cost of physically performing source distribution) or via network download at no charge. Requests may be submitted via <https://github.com/GehDoc/svg-to-video/issues>.

---

## 2. Optional npm Dependency: `ffmpeg-static`

- **Package**: `ffmpeg-static` (`^5.3.0`, declared in `optionalDependencies`)
- **License**: **GPL-3.0-or-later**
- **Repository**: <https://github.com/eugeneware/ffmpeg-static>
- **Behavior**: The `@gehdoc/svg-to-video` npm tarball itself does not bundle FFmpeg binaries. Unless omitted at install time, `ffmpeg-static`'s install script downloads prebuilt static `ffmpeg` binaries (`b6.1.1`) from <https://github.com/eugeneware/ffmpeg-static/releases> (repackaging upstream builds from <https://johnvansickle.com/ffmpeg/>, <https://www.gyan.dev/ffmpeg/builds/>, <https://github.com/sudo-nautilus/FFmpeg-Builds-Win32/>, <https://evermeet.cx/pub/ffmpeg/>, and <https://osxexperts.net/>).
- **Opt-Out**: Install with `npm install --omit=optional` (or `--ignore-scripts`) and provide your own FFmpeg executable via system `PATH`, `--ffmpeg-path`, `FFMPEG_PATH`, or `FFMPEG_EXECUTABLE_PATH`.

---

## 3. Docker Base OS, Chromium & Fonts (`node:24-trixie-slim`)

The Docker image installs Debian Trixie packages (`chromium`, `fontconfig`, `fonts-freefont-ttf`, `fonts-liberation`, `fonts-noto-color-emoji`, `fonts-noto-cjk`, `fonts-noto-cjk-extra`, `fonts-ipafont-gothic`, `fonts-wqy-zenhei`) on top of `node:24-trixie-slim`.

- Package copyrights and license files inside the container: `/usr/share/doc/*/copyright`
- Inspect exact installed package versions inside a container: `docker run --rm --entrypoint dpkg-query gehdoc/svg-to-video:<tag> -W`
- Historical and current Debian source packages are available through <https://snapshot.debian.org/> and <https://packages.debian.org/trixie/>; unmodified GPL/LGPL packages shipped in the container's Debian layers are likewise covered by the maintainer's GPLv3 Section 6(b) written offer above.
