const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const chalk = require('chalk');

const PLUGINS_DIR = path.join(__dirname, '..', 'plugins');
const SUPPORTED_EXTS = ['.js', '.cjs', '.mjs', '.ts', '.tsx', '.go', '.py', '.sh'];

const PLUGIN_PRIORITY = [
    'menu', 'call', 'inspector', 'richgame', 'obfuscator', 'store',
    'downloader', 'search', 'ai', 'maker', 'ephoto', 'audio', 'tools',
    'fun', 'stalk', 'islami', 'sticker', 'primbon', 'rpg', 'clan',
    'game', 'group', 'group-extra', 'setup', 'cloner', 'owner',
    'broadcast', 'cpanel', 'jadibot', 'am', 'extras', 'utility'
];

let loadedPlugins = [];
let commandMap = new Map();
let validCommands = [];
let validCommandsSet = new Set();
let activeWatchers = [];
let reloadTimer = null;

function isSupportedPluginFile(name) {
    const lower = String(name || '').toLowerCase();
    return SUPPORTED_EXTS.some((ext) => lower.endsWith(ext));
}

function getFileExt(filePath) {
    return path.extname(filePath).toLowerCase();
}

function extractCasesFromSource(sourceCode) {
    const matches = [...String(sourceCode || '').matchAll(/case\s+["'`]([^"'`]+)["'`]\s*:/g)];
    return [...new Set(matches.map((m) => m[1].toLowerCase()))];
}

function extractPluginManifest(sourceCode) {
    const raw = String(sourceCode || '');
    const m = raw.match(/(?:\/\/|#)\s*@plugin\s+(\{[^\r\n]+\})/i);
    if (m) {
        try {
            const parsed = JSON.parse(m[1]);
            if (parsed && typeof parsed === 'object') return parsed;
        } catch (_) {}
    }
    const cmdsMatch = raw.match(/commands\s*[:=]\s*\[([^\]]+)\]/i);
    if (cmdsMatch) {
        const items = [...cmdsMatch[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map((x) => x[1].toLowerCase().trim()).filter(Boolean);
        if (items.length) return { commands: [...new Set(items)] };
    }
    return null;
}

function getCategoryFromFile(filePath) {
    const rel = path.relative(PLUGINS_DIR, filePath).replace(/\\/g, '/');
    if (rel.includes('/')) {
        return rel.split('/')[0].toLowerCase();
    }
    return path.basename(filePath, getFileExt(filePath)).toLowerCase();
}

function walkPluginDir(dir, includeHelpers = false) {
    if (!fs.existsSync(dir)) return [];
    const results = [];
    let entries = [];
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
        return [];
    }

    for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (!includeHelpers && entry.name.startsWith('_')) continue;
            results.push(...walkPluginDir(fullPath, includeHelpers));
        } else if (entry.isFile() && isSupportedPluginFile(entry.name)) {
            if (!includeHelpers && entry.name.startsWith('_')) continue;
            results.push(fullPath);
        }
    }
    return results;
}

function getPluginFiles() {
    const files = walkPluginDir(PLUGINS_DIR, false);
    return files.sort((a, b) => {
        const catA = getCategoryFromFile(a);
        const catB = getCategoryFromFile(b);
        const idxA = PLUGIN_PRIORITY.indexOf(catA);
        const idxB = PLUGIN_PRIORITY.indexOf(catB);
        if (idxA !== -1 && idxB !== -1 && idxA !== idxB) return idxA - idxB;
        if (idxA !== -1 && idxB === -1) return -1;
        if (idxA === -1 && idxB !== -1) return 1;
        const relA = path.relative(PLUGINS_DIR, a).replace(/\\/g, '/');
        const relB = path.relative(PLUGINS_DIR, b).replace(/\\/g, '/');
        return relA.localeCompare(relB);
    });
}

function clearHelperCache() {
    const allFiles = walkPluginDir(PLUGINS_DIR, true);
    for (const fp of allFiles) {
        if (path.basename(fp).startsWith('_') && ['.js', '.cjs'].includes(getFileExt(fp))) {
            try {
                delete require.cache[require.resolve(fp)];
            } catch (_) {}
        }
    }
}

function loadTypeScriptPluginInProcess(filePath) {
    const ts = require('typescript');
    const Module = require('module');
    const raw = fs.readFileSync(filePath, 'utf8');
    const transpiled = ts.transpileModule(raw, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            esModuleInterop: true,
            allowSyntheticDefaultImports: true,
            jsx: ts.JsxEmit.React
        },
        fileName: filePath
    });
    const mod = new Module(filePath, module);
    mod.filename = filePath;
    mod.paths = Module._nodeModulePaths(path.dirname(filePath));
    mod._compile(transpiled.outputText, filePath);
    return mod.exports?.default || mod.exports;
}

function buildDynamicEsmExecutor(filePath) {
    let cachedMod = null;
    let cachedMtime = 0;
    return async (ctx) => {
        const st = fs.statSync(filePath);
        if (!cachedMod || cachedMtime !== st.mtimeMs) {
            const modUrl = `${pathToFileURL(filePath).href}?t=${st.mtimeMs}`;
            const imported = await import(modUrl);
            cachedMod = imported?.default || imported;
            cachedMtime = st.mtimeMs;
        }
        if (cachedMod && typeof cachedMod.execute === 'function') {
            return cachedMod.execute(ctx);
        }
        if (typeof cachedMod === 'function') {
            return cachedMod(ctx);
        }
        return false;
    };
}

function buildSubprocessExecutor(filePath, ext) {
    return async (ctx) => {
        const { Dinz, m, command, args, text, body, usedPrefix, isCreator, isPrem, senderNumber, Reply } = ctx;
        const payload = JSON.stringify({
            command,
            args,
            text,
            body,
            usedPrefix,
            isCreator: Boolean(isCreator),
            isPrem: Boolean(isPrem),
            isGroup: Boolean(m?.isGroup),
            chat: m?.chat || '',
            sender: m?.sender || '',
            senderNumber: senderNumber || '',
            pushName: m?.pushName || ''
        });

        let bin = '';
        let binArgs = [];
        if (ext === '.go') {
            bin = 'go';
            binArgs = ['run', filePath];
        } else if (ext === '.py') {
            bin = 'python3';
            binArgs = [filePath];
        } else if (ext === '.sh') {
            bin = 'bash';
            binArgs = [filePath];
        } else if (ext === '.ts' || ext === '.tsx') {
            bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
            binArgs = ['--yes', 'tsx', filePath];
        } else {
            return false;
        }

        const out = await new Promise((resolve, reject) => {
            const child = spawn(bin, binArgs, {
                cwd: process.cwd(),
                timeout: 30000,
                stdio: ['pipe', 'pipe', 'pipe']
            });
            let stdout = '';
            let stderr = '';
            child.stdout.on('data', (d) => { stdout += d.toString(); });
            child.stderr.on('data', (d) => { stderr += d.toString(); });
            child.on('error', reject);
            child.on('close', (code) => {
                if (code === 0) resolve(stdout.trim());
                else reject(new Error(stderr.trim() || `${bin} exit ${code}`));
            });
            child.stdin.write(payload);
            child.stdin.end();
        });

        if (!out) return true;
        try {
            const parsed = JSON.parse(out);
            if (parsed.react) {
                await Dinz.sendMessage(m.chat, { react: { text: String(parsed.react), key: m.key } }).catch(() => {});
            }
            if (parsed.reply) {
                await Reply(String(parsed.reply));
            }
            if (parsed.imageUrl) {
                await Dinz.sendMessage(m.chat, { image: { url: parsed.imageUrl }, caption: parsed.caption || '' }, { quoted: m });
            }
            return true;
        } catch (_) {
            await Reply(out);
            return true;
        }
    };
}

function loadAllPlugins(silent = false) {
    clearHelperCache();

    const files = getPluginFiles();
    const nextPlugins = [];
    const nextMap = new Map();
    const nextCmdSet = new Set();
    const categorySet = new Set();
    const loadErrors = [];

    for (const filePath of files) {
        const ext = getFileExt(filePath);
        const relName = path.relative(PLUGINS_DIR, filePath).replace(/\\/g, '/');
        const folderCat = getCategoryFromFile(filePath);
        const baseName = path.basename(filePath, ext);

        try {
            let entry = null;

            if (ext === '.js' || ext === '.cjs') {
                delete require.cache[require.resolve(filePath)];
                const plugin = require(filePath);
                if (!plugin || typeof plugin.execute !== 'function') {
                    console.warn(chalk.yellow(`[Plugins] Melewati ${relName}: tidak mengekspor execute(ctx)`));
                    continue;
                }
                let detected = [];
                if (Array.isArray(plugin.commands) && plugin.commands.length > 0) {
                    detected = [...new Set(plugin.commands.map((c) => String(c).toLowerCase()).filter(Boolean))];
                } else {
                    const rawSource = fs.readFileSync(filePath, 'utf8');
                    detected = extractCasesFromSource(rawSource);
                }
                entry = {
                    name: plugin.name || baseName,
                    category: plugin.category || folderCat,
                    folder: folderCat,
                    lang: ext.slice(1),
                    fileName: relName,
                    filePath,
                    commands: detected,
                    menuCommands: Array.isArray(plugin.menuCommands) ? plugin.menuCommands : undefined,
                    isOwner: Boolean(plugin.isOwner),
                    isPremium: Boolean(plugin.isPremium),
                    isAdmin: Boolean(plugin.isAdmin),
                    execute: plugin.execute
                };
            } else if (ext === '.mjs') {
                const rawSource = fs.readFileSync(filePath, 'utf8');
                const manifest = extractPluginManifest(rawSource);
                const detected = Array.isArray(manifest?.commands) && manifest.commands.length
                    ? [...new Set(manifest.commands.map((c) => String(c).toLowerCase()).filter(Boolean))]
                    : extractCasesFromSource(rawSource);
                if (!detected.length) continue;
                entry = {
                    name: manifest?.name || baseName,
                    category: manifest?.category || folderCat,
                    folder: folderCat,
                    lang: 'esm',
                    fileName: relName,
                    filePath,
                    commands: detected,
                    execute: buildDynamicEsmExecutor(filePath)
                };
            } else if (ext === '.ts' || ext === '.tsx') {
                let tsPlugin = null;
                try {
                    tsPlugin = loadTypeScriptPluginInProcess(filePath);
                } catch (tsErr) {
                    console.warn(chalk.yellow(`[Plugins] TS transpile fallback (${relName}):`), tsErr?.message || tsErr);
                }
                if (tsPlugin && (typeof tsPlugin.execute === 'function' || typeof tsPlugin.run === 'function')) {
                    const rawCmds = Array.isArray(tsPlugin.commands) ? tsPlugin.commands : (Array.isArray(tsPlugin.cmd) ? tsPlugin.cmd : (tsPlugin.cmd ? [tsPlugin.cmd] : []));
                    const detected = [...new Set(rawCmds.map((c) => String(c).toLowerCase()).filter(Boolean))];
                    if (!detected.length) continue;
                    entry = {
                        name: tsPlugin.name || baseName,
                        category: tsPlugin.category || folderCat,
                        folder: folderCat,
                        lang: ext.slice(1),
                        fileName: relName,
                        filePath,
                        commands: detected,
                        menuCommands: Array.isArray(tsPlugin.menuCommands) ? tsPlugin.menuCommands : undefined,
                        isOwner: Boolean(tsPlugin.isOwner),
                        isPremium: Boolean(tsPlugin.isPremium),
                        isAdmin: Boolean(tsPlugin.isAdmin),
                        execute: typeof tsPlugin.execute === 'function'
                            ? tsPlugin.execute
                            : (ctx) => tsPlugin.run(ctx)
                    };
                } else {
                    const rawSource = fs.readFileSync(filePath, 'utf8');
                    const manifest = extractPluginManifest(rawSource);
                    const detected = Array.isArray(manifest?.commands) && manifest.commands.length
                        ? [...new Set(manifest.commands.map((c) => String(c).toLowerCase()).filter(Boolean))]
                        : extractCasesFromSource(rawSource);
                    if (!detected.length) continue;
                    entry = {
                        name: manifest?.name || baseName,
                        category: manifest?.category || folderCat,
                        folder: folderCat,
                        lang: ext.slice(1),
                        fileName: relName,
                        filePath,
                        commands: detected,
                        execute: buildSubprocessExecutor(filePath, ext)
                    };
                }
            } else if (ext === '.go' || ext === '.py' || ext === '.sh') {
                const rawSource = fs.readFileSync(filePath, 'utf8');
                const manifest = extractPluginManifest(rawSource);
                const detected = Array.isArray(manifest?.commands) && manifest.commands.length
                    ? [...new Set(manifest.commands.map((c) => String(c).toLowerCase()).filter(Boolean))]
                    : [];
                if (!detected.length) {
                    console.warn(chalk.yellow(`[Plugins] Melewati ${relName}: tambahkan header @plugin dengan daftar commands`));
                    continue;
                }
                entry = {
                    name: manifest?.name || baseName,
                    category: manifest?.category || folderCat,
                    folder: folderCat,
                    lang: ext.slice(1),
                    fileName: relName,
                    filePath,
                    commands: detected,
                    execute: buildSubprocessExecutor(filePath, ext)
                };
            }

            if (!entry) continue;
            nextPlugins.push(entry);
            categorySet.add(folderCat);
            for (const cmd of entry.commands) {
                nextCmdSet.add(cmd);
                if (!nextMap.has(cmd)) nextMap.set(cmd, []);
                nextMap.get(cmd).push(entry);
            }
        } catch (err) {
            loadErrors.push({ file: relName, error: err.message });
            console.error(chalk.red(`[Plugins] Gagal memuat ${relName}:`), err.message);
        }
    }

    loadedPlugins = nextPlugins;
    commandMap = nextMap;
    validCommandsSet = nextCmdSet;
    validCommands = [...nextCmdSet];

    if (!silent) {
        console.log(
            chalk.cyan(`[Plugins] ${loadedPlugins.length} fitur dimuat dari ${categorySet.size} kategori (${validCommands.length} command aktif)`)
        );
    }

    installWatchers(true);
    return { plugins: loadedPlugins, validCommands, categories: [...categorySet].sort(), errors: loadErrors };
}

function collectWatchDirs(dir) {
    if (!fs.existsSync(dir)) return [];
    const dirs = [dir];
    try {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory() && !entry.name.startsWith('.')) {
                dirs.push(...collectWatchDirs(path.join(dir, entry.name)));
            }
        }
    } catch (_) {}
    return dirs;
}

function scheduleReload(changedLabel) {
    if (reloadTimer) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
        reloadTimer = null;
        console.log(chalk.blue('[Plugins] Reload:'), changedLabel);
        loadAllPlugins(true);
    }, 300);
    if (reloadTimer.unref) reloadTimer.unref();
}

const watchedDirSet = new Set();

function installWatchers(scanNew = false) {
    if (activeWatchers.length > 0 && !scanNew) return;

    const dirs = collectWatchDirs(PLUGINS_DIR);
    for (const dir of dirs) {
        if (watchedDirSet.has(dir)) continue;
        try {
            const watcher = fs.watch(dir, (eventType, filename) => {
                if (!filename || !isSupportedPluginFile(filename)) return;
                const relDir = path.relative(PLUGINS_DIR, dir).replace(/\\/g, '/');
                const label = relDir ? `${relDir}/${filename}` : String(filename);
                scheduleReload(label);
            });
            if (watcher && typeof watcher.unref === 'function') watcher.unref();
            watcher.on('error', () => {});
            activeWatchers.push(watcher);
            watchedDirSet.add(dir);
        } catch (_) {}
    }
}

async function dispatch(command, ctx) {
    const candidates = commandMap.get(command);
    if (!candidates || candidates.length === 0) return false;

    for (const plugin of candidates) {
        const handled = await plugin.execute(ctx);
        if (handled !== false) {
            return true;
        }
    }
    return false;
}

function getValidCommands() {
    if (loadedPlugins.length === 0) loadAllPlugins(true);
    return validCommands;
}

function getValidCommandsSet() {
    if (loadedPlugins.length === 0) loadAllPlugins(true);
    return validCommandsSet;
}

function getLoadedPlugins() {
    if (loadedPlugins.length === 0) loadAllPlugins(true);
    return loadedPlugins;
}

loadAllPlugins(true);

module.exports = {
    PLUGINS_DIR,
    SUPPORTED_EXTS,
    PLUGIN_PRIORITY,
    getPluginFiles,
    loadAllPlugins,
    dispatch,
    getValidCommands,
    getValidCommandsSet,
    getLoadedPlugins
};
