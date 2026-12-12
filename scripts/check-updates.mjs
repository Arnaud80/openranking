import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const findings = [];
const errors = [];
async function json(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'openranking-update-check', ...(process.env.GITHUB_TOKEN && url.startsWith('https://api.github.com/') ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}
async function check(label, fn) {
  try { await fn(); } catch (error) { errors.push(`${label}: ${error.message}`); }
}
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
await check('npm', async () => {
  for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
    await check(name, async () => {
      const metadata = await json(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`);
      const current = lock.packages?.[`node_modules/${name}`]?.version;
      if (!current) throw new Error('version absente du lockfile');
      if (current !== metadata.version) findings.push(`npm ${name}: ${current} → ${metadata.version} (déclaré ${range}, compatibilité à vérifier)`);
    });
  }
});
await check('Node.js', async () => {
  const major = Number(pkg.engines.node.match(/\d+/)[0]);
  const releases = await json('https://nodejs.org/dist/index.json');
  const latest = releases.find(r => r.version.startsWith(`v${major}.`));
  if (!latest) throw new Error(`aucune release Node ${major}`);
  if (process.version !== latest.version) findings.push(`Node.js: ${process.version} → ${latest.version} (cible ${pkg.engines.node})`);
});
await check('GitHub Actions', async () => {
  const actions = new Map();
  for (const file of readdirSync('.github/workflows').filter(f => /\.ya?ml$/.test(f))) {
    for (const match of readFileSync(`.github/workflows/${file}`, 'utf8').matchAll(/uses:\s*([\w.-]+\/[\w.-]+)(?:\/[\w./-]+)?@([^\s#]+)(?:[ \t]+#[ \t]+(v\d+\.\d+\.\d+))?/g)) {
      // Les références figées par SHA portent leur version dans le commentaire.
      actions.set(match[1], match[3] ?? match[2]);
    }
  }
  for (const [repo, ref] of actions) await check(repo, async () => {
    const release = await json(`https://api.github.com/repos/${repo}/releases/latest`);
    const latest = release.tag_name;
    const matches = /^v\d+$/.test(ref) ? latest === ref || latest.startsWith(`${ref}.`) : latest === ref;
    if (!matches) findings.push(`Action ${repo}: ${ref} → ${latest}`);
  });
});
if (!process.env.GITHUB_ACTIONS) {
  for (const [tool, args] of [['docker', ['version', '--format', '{{.Server.Version}}']], ['npm', ['--version']], ['git', ['--version']]]) {
    const result = spawnSync(tool, args, { encoding: 'utf8', timeout: 20000 });
    if (result.error || result.status !== 0) errors.push(`${tool}: indisponible ou non opérationnel`);
    else console.log(`${tool}: ${result.stdout.trim()}`);
  }
}
const report = { findings: findings.sort(), errors: errors.sort() };
writeFileSync('updates-report.json', JSON.stringify(report, null, 2) + '\n');
console.log([...report.findings, ...report.errors.map(e => `ERREUR: ${e}`)].join('\n') || 'Tous les composants vérifiés sont à jour.');
process.exitCode = errors.length ? 2 : findings.length ? 1 : 0;
