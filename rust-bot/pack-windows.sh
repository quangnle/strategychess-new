#!/bin/sh
# Packs what a Windows computer needs to play the bot against itself:
#   rust-bot/pack-windows.sh   ->   rust-bot/data/taki-selfplay-windows.zip
set -e
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
mkdir "$work/taki-selfplay"
cp -R Cargo.toml Cargo.lock network.bin src "$work/taki-selfplay/"
# Windows wants its own line ends, and Notepad a mark that the text is UTF-8
for file in CHAY.bat CAU-HINH.txt; do
    awk '{ printf "%s\r\n", $0 }' "windows/$file" > "$work/taki-selfplay/$file"
done
{ printf '\357\273\277'; awk '{ printf "%s\r\n", $0 }' windows/HUONG-DAN.txt; } > "$work/taki-selfplay/HUONG-DAN.txt"
(cd "$work" && zip -qrX taki.zip taki-selfplay)
mkdir -p data
mv "$work/taki.zip" data/taki-selfplay-windows.zip
echo "$PWD/data/taki-selfplay-windows.zip"
