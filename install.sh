#!/usr/bin/env bash
# Install php-goto-implementation from the latest GitHub Release.
# Usage: curl -fsSL https://raw.githubusercontent.com/dmiseev/php-goto-implementation/main/install.sh | bash

set -euo pipefail

REPO="dmiseev/php-goto-implementation"
API="https://api.github.com/repos/${REPO}/releases/latest"

if ! command -v code >/dev/null 2>&1; then
    if [ -x "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" ]; then
        CODE="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
    else
        echo "error: 'code' CLI not found. In VS Code: Cmd+Shift+P -> 'Shell Command: Install code command in PATH'." >&2
        exit 1
    fi
else
    CODE="code"
fi

echo "Fetching latest release info..."
VSIX_URL=$(curl -fsSL "${API}" \
    | grep -oE '"browser_download_url": *"[^"]+\.vsix"' \
    | head -n1 \
    | sed -E 's/.*"([^"]+)"$/\1/')

if [ -z "${VSIX_URL}" ]; then
    echo "error: no .vsix asset found in latest release at https://github.com/${REPO}/releases" >&2
    exit 1
fi

TMP=$(mktemp -d)
trap 'rm -rf "${TMP}"' EXIT
VSIX="${TMP}/php-goto-implementation.vsix"

echo "Downloading ${VSIX_URL}"
curl -fsSL -o "${VSIX}" "${VSIX_URL}"

echo "Installing into VS Code..."
"${CODE}" --install-extension "${VSIX}" --force

echo
echo "Done. Reload VS Code (Cmd+Shift+P -> 'Developer: Reload Window')."
echo "Bind a key (see README) — recommended: Cmd+Enter on PHP files."
