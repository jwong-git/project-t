// Builds the whole game into one HTML file.
// Usage: node tools/build.mjs dev | beta | release
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { build, transform } from 'esbuild';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

// Finished story pictures, by name. A name without a file keeps its drawn stand-in (src/story/pictures.js).
async function storyPictures() {
  const folder = new URL('src/story/pictures/', root);
  const files = (await readdir(folder)).filter((f) => /\.(png|jpe?g|webp)$/.test(f));
  return Object.fromEntries(await Promise.all(files.map(async (f) => [f.replace(/\.\w+$/, ''), `data:image/${f.endsWith('jpg') ? 'jpeg' : f.split('.').pop()};base64,${(await readFile(new URL(f, folder))).toString('base64')}`])));
}

export async function buildGame(channel) {
  if (!['dev', 'beta', 'release'].includes(channel)) throw new Error(`Unknown channel: ${channel}`);
  const { version } = JSON.parse(await read('package.json'));
  // A version like 0.3.0-beta.1 already says that it is a Beta.
  const label = `v${version}${channel === 'dev' ? ' DEV' : channel === 'beta' && !version.includes('beta') ? ' Beta' : ''}`;
  const result = await build({
    entryPoints: [new URL('src/ui/main.js', root).pathname],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    charset: 'utf8',
    define: { __VERSION__: JSON.stringify(label), __CHANNEL__: JSON.stringify(channel), __PICTURES__: JSON.stringify(await storyPictures()) },
  });
  const script = result.outputFiles[0].text.replaceAll('</script', '<\\/script');
  // The fonts go into the file, so the game looks the same without a connection.
  const font = async (family, weight, file) => `@font-face{font-family:${JSON.stringify(family)};font-weight:${weight};src:url(data:font/woff2;base64,${(await readFile(new URL(`src/ui/fonts/${file}`, root))).toString('base64')}) format("woff2")}`;
  const fonts = await Promise.all([font('Lilita One', 400, 'lilita-one-400.woff2'), font('Nunito', 700, 'nunito-700.woff2'), font('Nunito', 800, 'nunito-800.woff2')]);
  // Nested rules become plain ones, for browsers that do not know nesting yet.
  const screens = (await transform(await read('src/ui/screens.css'), { loader: 'css', target: ['chrome100', 'safari15', 'firefox100'], charset: 'utf8' })).code;
  const style = `${await read('src/ui/style.css')}\n${screens}\n${await read('src/story/story.css')}\n/* Fonts under the SIL Open Font License 1.1 (openfontlicense.org): Lilita One, Copyright 2011 Juan Montoreano; Nunito, Copyright 2014 The Nunito Project Authors. */\n${fonts.join('\n')}`;
  const html = (await read('src/index.html')).replace('/*STYLE*/', () => style).replace('/*SCRIPT*/', () => script);
  await mkdir(new URL('dist/', root), { recursive: true });
  const file = new URL(`dist/project-t-${channel}.html`, root);
  await writeFile(file, html);
  return file.pathname;
}

if (process.argv[1] === new URL(import.meta.url).pathname) console.log(await buildGame(process.argv[2] || 'dev'));
