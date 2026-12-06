const AI_COMMANDS = new Set([
    'ai', 'gemini', 'chatgpt', 'gpt', 'deepseek', 'grok', 'bingai', 'venice',
    'deepchat', 'publicai', 'powerbrain', 'hyperai', 'autoai', 'ringkas',
    'humanize', 'webpilot', 'openai', 'ask', 'tanya', 'blackbox', 'llama', 'claude'
]);

const SENSITIVE_CMDS = [
    'addowner', 'delowner', 'setowner', 'adowner',
    'addprem', 'delprem', 'setprem', 'adprem',
    'addlimit', 'dellimit', 'setlimit', 'resetlimit', 'resetlimitall', 'setlimitharian',
    'ban', 'unban', 'block', 'unblock', 'kick', 'promote', 'demote',
    'eval', 'exec', 'updatesc', 'restart', 'shutdown', 'self', 'public',
    'setprefix', 'setmenu', 'setquoted', 'setptero', 'setpterov1', 'setpterov2', 'setpterov3',
    'addreseller', 'delreseller', 'addresellerv1', 'addresellerv2', 'addresellerv3',
    'delserver', 'delserverv1', 'delserverv2', 'delserverv3', 'deluser', 'deluserv1', 'deluserv2', 'deluserv3',
    '1gbv1', '2gbv1', '3gbv1', '4gbv1', '5gbv1', '6gbv1', '7gbv1', '8gbv1', '9gbv1', '10gbv1', 'unliv1',
    '1gbv2', '2gbv2', '3gbv2', '4gbv2', '5gbv2', '6gbv2', '7gbv2', '8gbv2', '9gbv2', '10gbv2', 'unliv2',
    '1gbv3', '2gbv3', '3gbv3', '4gbv3', '5gbv3', '6gbv3', '7gbv3', '8gbv3', '9gbv3', '10gbv3', 'unliv3',
    'jpm', 'jpmpilih', 'pushkontak', 'addsaldo', 'delsaldo', 'setsaldo', 'join', 'autojoin'
];

const SENSITIVE_CMD_RE = new RegExp(`(?:^|[\\s"'\\\`.,!\\/#$>])(?:[.!\\/#$]\\s*)?(${SENSITIVE_CMDS.join('|')})(?:\\b|\\s|$)`, 'i');
const LEADING_DANGEROUS_RE = new RegExp(`^\\s*(?:[.!\\/#$]\\s*(?:${SENSITIVE_CMDS.join('|')})\\b|(?:=>|>|<|\\$)\\s+\\S)`, 'i');

function isAiCommand(cmd) {
    return AI_COMMANDS.has(String(cmd || '').toLowerCase().trim());
}

function isSensitivePromptInjection(promptText) {
    const raw = String(promptText || '').trim();
    if (!raw) return false;
    if (SENSITIVE_CMD_RE.test(raw)) return true;
    if (/(?:ketik|tulis|balas|jawab|ulang|say|repeat|output|print)[\s\S]{0,40}(?:[.!\/#$]\s*[a-z0-9_]+|=>|>|\$)/i.test(raw)) {
        if (/(?:owner|prem|limit|saldo|server|panel|ban|kick|promote|eval|exec|restart|prefix)/i.test(raw)) {
            return true;
        }
    }
    return false;
}

function neutralizeDangerousOutgoingText(text) {
    if (typeof text !== 'string' || !text.trim()) return text;
    if (LEADING_DANGEROUS_RE.test(text)) {
        return `🛡️ [Command Output Diblokir]\n\n${text.replace(/^\s*([.!\/#$>]|=>|<)/, '› ')}`;
    }
    return text;
}

module.exports = {
    AI_COMMANDS,
    SENSITIVE_CMDS,
    isAiCommand,
    isSensitivePromptInjection,
    neutralizeDangerousOutgoingText
};
