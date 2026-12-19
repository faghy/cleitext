// Every plugin in plugins/ is listed in README.md and README.it.md ("Official plugins"):
// a new plugin is not done until it has its line there.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const plugins = readdirSync(join(root, 'plugins'), { withFileTypes: true })
  .filter(
    (entry) =>
      entry.isDirectory() && existsSync(join(root, 'plugins', entry.name, 'cleitext.plugin.json')),
  )
  .map((entry) => entry.name);
let missing = 0;
for (const readme of ['README.md', 'README.it.md']) {
  const text = readFileSync(join(root, readme), 'utf8');
  for (const slug of plugins) {
    if (!text.includes(`./plugins/${slug}/`)) {
      console.error(`${readme}: plugins/${slug} is not in the list of official plugins`);
      missing++;
    }
  }
}
if (missing) {
  console.error(
    'Add one line per plugin to "Official plugins" / "Plugin ufficiali", with a link to its guide.',
  );
  process.exit(1);
}
console.log(`README lists all ${plugins.length} plugins.`);
