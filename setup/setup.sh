#!/bin/sh
# One-time setup, with network. Everything the timed runs use is downloaded or generated here,
# into build/, so the runs themselves need no network.
set -eu
cd "$(dirname "$0")/.."
NODE=v22.21.1   # closest Node 22 with musl builds for x64 and arm64; BrowserPod ships 22.15.0
NPM=10.9.2      # the npm BrowserPod ships; every target runs this copy
# 32-bit x86 for CheerpX: 3.22 is the newest Alpine whose x86 Node is 22
CHEERPX_BASE=docker.io/library/alpine:3.22@sha256:23558a66803d145a7de308d51eb337021dd9c216d88d86ddc1b879be9f774e08
ALPINE=https://dl-cdn.alpinelinux.org/alpine/v3.24/main
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

npm ci
rm -rf build && mkdir -p build/inputs build/unkernel build/cheerpx

# unkernel: the Alpine image its kernel boots, from the release of the pinned npm package
TAG=v$(node -p 'require("unkernel/package.json").version')
curl -fsSL -o build/unkernel/distros.json "https://github.com/pithings/unkernel/releases/download/$TAG/distros.json"
curl -fsSL -o build/unkernel/alpine.erofs "https://github.com/pithings/unkernel/releases/download/$TAG/alpine.erofs"
want=$(node -p 'require("./build/unkernel/distros.json").distros.find(d => d.name === "alpine").sha256')
echo "$want  build/unkernel/alpine.erofs" | sha256sum -c -

# Node for the two Alpine targets: native (x86_64) and unkernel (aarch64). Node's musl builds
# need libstdc++ and libgcc, which Alpine's base system lacks, so they go in node/lib.
curl -fsSL -o "$tmp/SHASUMS256.txt" "https://unofficial-builds.nodejs.org/download/release/$NODE/SHASUMS256.txt"
for arch in x86_64 aarch64; do
	case $arch in x86_64) nodearch=x64 ;; aarch64) nodearch=arm64 ;; esac
	file=node-$NODE-linux-$nodearch-musl.tar.gz
	curl -fsSL -o "$tmp/$file" "https://unofficial-builds.nodejs.org/download/release/$NODE/$file"
	(cd "$tmp" && grep " $file\$" SHASUMS256.txt | sha256sum -c -)
	mkdir -p "$tmp/$arch/node/lib" "$tmp/$arch/apk"
	tar xzf "$tmp/$file" -C "$tmp/$arch/node" --strip-components=1 --wildcards '*/bin/node'
	curl -fsSL "$ALPINE/$arch/APKINDEX.tar.gz" | tar xzO APKINDEX >"$tmp/APKINDEX"
	for pkg in libstdc++ libgcc; do
		version=$(awk -v p="$pkg" '/^P:/ { name = substr($0, 3) } /^V:/ && name == p { print substr($0, 3); exit }' "$tmp/APKINDEX")
		curl -fsSL "$ALPINE/$arch/$pkg-$version.apk" | tar xzf - -C "$tmp/$arch/apk" 2>/dev/null
	done
	cp -P "$tmp/$arch"/apk/usr/lib/libstdc++.so.6* "$tmp/$arch"/apk/usr/lib/libgcc_s.so.1 "$tmp/$arch/node/lib/"
	tar czf "build/inputs/node-$arch.tar.gz" -C "$tmp/$arch" node
done

# The app the Node tool workloads run, with its node_modules installed here
mkdir -p "$tmp/app" "$tmp/npm-ci/npm"
cp -R setup/npm-app/. "$tmp/app/"
(cd "$tmp/app" && npx -y "npm@$NPM" ci --cache "$tmp/npm-ci/npm-cache" --ignore-scripts --no-audit --no-fund)
tar czf build/inputs/app.tar.gz -C "$tmp" app
# npm-ci: npm and a cache holding every package the app needs, so it installs offline
rm -rf "$tmp/npm-ci/npm-cache/_logs"
npm pack "npm@$NPM" --silent --pack-destination "$tmp" >/dev/null
tar xzf "$tmp/npm-$NPM.tgz" -C "$tmp/npm-ci/npm" --strip-components=1
tar czf build/inputs/npm-ci.tar.gz -C "$tmp/npm-ci" npm-cache npm
# node-cpu's script, unkernel's own (test/guest/app/cpu.js in github.com/pithings/unkernel)
cp setup/cpu.js build/inputs/

# CheerpX's disk: 32-bit Alpine with its Node, as ext2. The image is made in the container, so its
# files belong to root.
podman run --rm --platform linux/386 -v "$PWD/build/cheerpx:/out:Z" "$CHEERPX_BASE" sh -euc '
	apk add --no-cache nodejs >/dev/null
	mkdir /rootfs
	tar -cf - -C / --exclude=./rootfs --exclude=./out --exclude=./proc --exclude=./sys --exclude=./dev . | tar -xf - -C /rootfs
	mkdir -p /rootfs/proc /rootfs/sys /rootfs/dev
	apk add --no-cache e2fsprogs >/dev/null
	mkfs.ext2 -q -b 4096 -d /rootfs /out/alpine-x86.ext2 2G'

node setup/text-inputs.mjs
podman pull "$(node -p 'require("./config.json").targets.native.image')"
echo "setup finished: everything is downloaded and build/ is ready"
