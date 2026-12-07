set -e
rm -rf dist && mkdir -p dist/assets
npx esbuild src/game.js --bundle --minify --format=esm --target=es2019 --outfile=dist/game.js --log-level=warning
cp src/index.html src/style.css dist/
cp src/assets/*.glb dist/assets/
