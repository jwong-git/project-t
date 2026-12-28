// Builds the whole game into one HTML file.
// Usage: node tools/build.mjs dev | beta | release
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

export async function buildGame(channel) {
  if (!['dev', 'beta', 'release'].includes(channel)) throw new Error(`Unknown channel: ${channel}`);
  const { version } = JSON.parse(await read('package.json'));
  const label = channel === 'release' ? `v${version}` : `v${version} ${channel === 'dev' ? 'DEV' : 'Beta'}`;
  const result = await build({
    entryPoints: [new URL('src/ui/main.js', root).pathname],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    charset: 'utf8',
    define: { __VERSION__: JSON.stringify(label), __CHANNEL__: JSON.stringify(channel) },
  });
  const script = result.outputFiles[0].text.replaceAll('</script', '<\\/script');
  const style = await read('src/ui/style.css');
  const html = (await read('src/index.html')).replace('/*STYLE*/', () => style).replace('/*SCRIPT*/', () => script);
  await mkdir(new URL('dist/', root), { recursive: true });
  const file = new URL(`dist/project-t-${channel}.html`, root);
  await writeFile(file, html);
  return file.pathname;
}

if (process.argv[1] === new URL(import.meta.url).pathname) console.log(await buildGame(process.argv[2] || 'dev'));
