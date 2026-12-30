#!/bin/sh
# Makes an app that can be opened from the Finder, with the bot, PyTorch, the training data
# and the best network inside:
#   npm run pack   ->   dist/Taki Lab-darwin-arm64/Taki Lab.app
# It needs a Mac with Apple silicon and Apple's command line tools, which bring Python 3.9.
set -e
cd "$(dirname "$0")"
bot=..
project=../..
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
taki="$work/taki"

mkdir -p "$taki/rust-bot/target/release" "$taki/tools" "$taki/first-data/networks"
cp "$bot/target/release/taki-bot" "$taki/rust-bot/target/release/"
mkdir "$taki/rust-bot/train"
cp "$bot"/train/*.py "$taki/rust-bot/train/"
cp "$project"/tools/taki-bench.js "$project"/tools/selfplay.js "$project"/tools/agents.js "$taki/tools/"
cp -R "$project/core-logic" "$project/ai-processor" "$taki/"
echo '{ "type": "module" }' > "$taki/package.json"
# -p keeps the times, or Python would compile everything again at every start
cp -Rp "$bot/.venv/lib/python3.9/site-packages" "$taki/python"
rm -rf "$taki"/python/pip "$taki"/python/pip-*

cp "$bot/data/10k.bin" "$bot/data/10k.static.npy" "$taki/first-data/"
best=$(node -p "JSON.parse(fs.readFileSync('$bot/data/lab.json')).best")
cp "$bot/data/networks/$best".* "$taki/first-data/networks/"
node -e "fs.writeFileSync(process.argv[1], JSON.stringify({ best: '$best', crowns: [{ name: '$best', at: new Date().toISOString() }], matches: [] }))" "$taki/first-data/lab.json"

npx electron-packager . "Taki Lab" --platform=darwin --arch=arm64 --out=dist --overwrite \
    --app-bundle-id=online.strategychess.taki-lab --extra-resource="$taki" \
    --ignore='^/dist' --ignore='^/test-lab\.js$' --ignore='^/pack\.sh$'
app="dist/Taki Lab-darwin-arm64/Taki Lab.app"
# Signed for this computer only. Without a paid Apple account other Macs will warn.
codesign --force --deep --sign - "$app"
codesign --verify "$app"
du -sh "$app"
