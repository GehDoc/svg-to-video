# Third-Party Notices & Licensing

The `@gehdoc/svg-to-video` source code is licensed under the **MIT License** (see [LICENSE](./LICENSE)).

When distributed as a Docker image (`gehdoc/svg-to-video`) or installed with optional binary packages, third-party components under separate open-source licenses are included or downloaded as detailed below.

---

## 1. Static FFmpeg & FFprobe in Docker (`mwader/static-ffmpeg:7.1`)

- **Component**: `/usr/local/bin/ffmpeg` and `/usr/local/bin/ffprobe`
- **Source Image**: `mwader/static-ffmpeg:7.1`
- **License**: **GNU General Public License v3.0 or later (GPLv3)**
- **Why GPLv3 Applies**: `svg-to-video`'s MP4, opaque MKV, and opaque MOV generators require `libx264` (`-c:v libx264`). Because `x264` is GPL-licensed, static FFmpeg binaries built with `--enable-gpl --enable-version3` (and external libraries such as `libx264`, `libx265`, etc.) are distributed under **GPLv3** rather than LGPL.
- **License Text**:
  - Inside the Docker container: `/app/THIRD_PARTY_GPL-3.0.txt` and `/usr/share/common-licenses/GPL-3`
  - Online: <https://www.gnu.org/licenses/gpl-3.0.txt>
- **Inspect Exact Build & Codec Configuration**:
  ```bash
  docker run --rm --entrypoint ffmpeg gehdoc/svg-to-video:latest -version
  docker run --rm --entrypoint ffmpeg gehdoc/svg-to-video:latest -buildconf
  ```
- **Corresponding Source & GPLv3 Section 6(b) Written Offer**:
  - Upstream static build scripts, Dockerfile, patches, and dependency manifests: <https://github.com/wader/static-ffmpeg>
  - Upstream FFmpeg source archives: <https://ffmpeg.org/download.html>
  - **Written Offer (GPLv3 Section 6(b))**: In accordance with Section 6(b) of the GNU General Public License v3.0, the maintainer offers to provide any third party, for a period of at least three (3) years from the date of distribution of any `gehdoc/svg-to-video` container image (and for no more than the reasonable cost of physically performing source distribution), a complete machine-readable copy of the Corresponding Source code for the `ffmpeg` and `ffprobe` binaries shipped in that image. Requests may be submitted via <https://github.com/GehDoc/svg-to-video/issues>.

---

## 2. Optional npm Dependency: `ffmpeg-static`

- **Package**: `ffmpeg-static` (`^5.3.0`, declared in `optionalDependencies`)
- **License**: **GPL-3.0-or-later**
- **Repository**: <https://github.com/eugeneware/ffmpeg-static>
- **Behavior**: The `@gehdoc/svg-to-video` npm tarball itself does not bundle FFmpeg binaries. When installed without `FFMPEG_SKIP_DOWNLOAD=true`, `ffmpeg-static`'s install script downloads prebuilt static `ffmpeg` binaries (`b6.1.1`) for your platform from:
  - Linux: <https://johnvansickle.com/ffmpeg/>
  - Windows: <https://www.gyan.dev/ffmpeg/builds/> and <https://github.com/sudo-nautilus/FFmpeg-Builds-Win32/>
  - macOS: <https://evermeet.cx/pub/ffmpeg/> and <https://osxexperts.net/>
- **Opt-Out**: Set `FFMPEG_SKIP_DOWNLOAD=true` during `npm install` and provide your own FFmpeg executable via system `PATH`, `--ffmpeg-path`, or `FFMPEG_PATH`.

---

## 3. Docker Base OS, Chromium & Fonts (`node:24-trixie-slim`)

The Docker image installs Debian Trixie packages (`chromium`, `fontconfig`, `fonts-freefont-ttf`, `fonts-liberation`, `fonts-noto-color-emoji`, `fonts-noto-cjk`, `fonts-noto-cjk-extra`, `fonts-ipafont-gothic`, `fonts-wqy-zenhei`) on top of `node:24-trixie-slim`.

- Package copyrights and license files inside the container: `/usr/share/doc/*/copyright`
- Debian source packages are available through the official Debian Trixie repositories (<https://packages.debian.org/trixie/>).
