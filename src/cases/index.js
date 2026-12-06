const CASE_COMMANDS = [
    'testcase',
    'caseinfo'
];

async function handleCase(ctx) {
    const { Dinz, m, command, text, args, usedPrefix = '.', isCreator, Reply } = ctx;
    const cmd = String(command || '').toLowerCase();

    switch (cmd) {
        case 'testcase': {
            await Reply(
                `✅ *Struktur Case Aktif!*\n` +
                `> ◦ *Command :* \`${usedPrefix}${cmd}\`\n` +
                `> ◦ *File :* \`src/cases/index.js\`\n` +
                `> ◦ *Chat :* ${m.isGroup ? 'Grup' : 'Private Chat (PC)'}\n` +
                `> ◦ *Argumen :* ${text || '-'}`
            );
            return true;
        }

        case 'caseinfo': {
            await Reply(
                `📦 *Daftar Command Case (${CASE_COMMANDS.length})*\n` +
                CASE_COMMANDS.map((c) => `> ◦ \`${usedPrefix}${c}\``).join('\n') +
                `\n\nTambahkan command baru di \`src/cases/index.js\` pada array \`CASE_COMMANDS\` & blok \`switch (cmd)\`.`
            );
            return true;
        }

        default:
            return false;
    }
}

module.exports = {
    commands: CASE_COMMANDS,
    handleCase
};
