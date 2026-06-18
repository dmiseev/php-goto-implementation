const vscode = require('vscode');

const output = vscode.window.createOutputChannel('PHP Goto Impl');

function activate(context) {
    output.appendLine('[activate] extension loaded');

    const disposable = vscode.commands.registerCommand(
        'phpGotoImpl.goToImplementation',
        async () => {
            output.appendLine('[command] invoked');
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                output.appendLine('[command] no active editor');
                return;
            }

            const range = editor.document.getWordRangeAtPosition(editor.selection.active);
            if (!range) {
                output.appendLine('[command] no word at cursor — abort');
                vscode.window.setStatusBarMessage('PHP Goto Impl: no word at cursor', 2000);
                return;
            }
            const symbol = editor.document.getText(range);
            const ctx = findEnclosingContext(editor.document, range);
            output.appendLine(`[command] symbol: ${symbol}, ctx: ${JSON.stringify(ctx)}`);

            let results = [];
            let placeholder = '';

            if (ctx.kind === 'interface-method') {
                results = await findMethodImplementations(ctx.name, symbol);
                placeholder = `Implementations of ${ctx.name}::${symbol}`;
            } else if (ctx.kind === 'class-method') {
                const interfaces = findClassInterfaces(editor.document, ctx.name);
                results = await findMethodInInterfaces(interfaces, symbol);
                placeholder = `Declarations of ${symbol} in ${interfaces.join(', ') || '<no interfaces>'}`;
            } else if (ctx.kind === 'class-declaration') {
                const interfaces = findClassInterfaces(editor.document, ctx.name);
                results = await findInterfaceDeclarations(interfaces);
                placeholder = `Interfaces of ${ctx.name}`;
            } else {
                results = await findImplementations(symbol);
                placeholder = `Implementations of ${symbol}`;
            }
            output.appendLine(`[command] found ${results.length} result(s)`);

            if (results.length === 0) {
                output.appendLine('[command] fallback to revealDefinition');
                await vscode.commands.executeCommand('editor.action.revealDefinition');
                return;
            }

            if (results.length === 1) {
                await openLocation(results[0]);
                return;
            }

            const picked = await vscode.window.showQuickPick(
                results.map(r => ({
                    label: r.className,
                    description: vscode.workspace.asRelativePath(r.uri),
                    location: r
                })),
                { placeHolder: placeholder }
            );
            if (picked) await openLocation(picked.location);
        }
    );

    context.subscriptions.push(disposable);
}

function findEnclosingContext(document, wordRange) {
    const lineText = document.lineAt(wordRange.start.line).text;
    const beforeWord = lineText.slice(0, wordRange.start.character);
    const lineKeyword = /\b(class|trait|interface)\s+(\w+)/.exec(lineText);
    if (lineKeyword && lineKeyword[2] === document.getText(wordRange)) {
        return { kind: `${lineKeyword[1]}-declaration`, name: lineKeyword[2] };
    }

    const isFunction = /\bfunction\s+$/.test(beforeWord);
    if (!isFunction) return { kind: 'symbol' };

    const textAbove = document.getText(new vscode.Range(0, 0, wordRange.start.line, 0));
    const re = /\b(interface|class|trait)\s+(\w+)/g;
    let last = null;
    let m;
    while ((m = re.exec(textAbove)) !== null) last = { keyword: m[1], name: m[2] };
    if (!last) return { kind: 'symbol' };
    if (last.keyword === 'interface') return { kind: 'interface-method', name: last.name };
    return { kind: 'class-method', name: last.name };
}

function findClassInterfaces(document, className) {
    const escClass = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:class|trait)\\s+${escClass}\\b[^{]*\\bimplements\\b([^{]+)\\{`);
    const m = re.exec(document.getText());
    if (!m) return [];
    return m[1]
        .split(',')
        .map(s => s.trim().replace(/^\\+/, '').split('\\').pop())
        .filter(s => /^\w+$/.test(s));
}

async function findMethodInInterfaces(interfaceNames, methodName) {
    if (interfaceNames.length === 0) return [];
    const escMethod = methodName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const methodRe = new RegExp(
        `\\b(?:public|protected)?\\s*(?:static\\s+)?function\\s+${escMethod}\\s*\\(`,
        'm'
    );

    const files = await vscode.workspace.findFiles(
        '**/*.php',
        '{**/vendor/**,**/var/**,**/node_modules/**,**/public/build/**}'
    );

    const results = [];
    await Promise.all(files.map(async uri => {
        try {
            const bytes = await vscode.workspace.fs.readFile(uri);
            const text = Buffer.from(bytes).toString('utf8');
            for (const iface of interfaceNames) {
                const escIface = iface.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const ifaceRe = new RegExp(`\\binterface\\s+${escIface}\\b[^{]*\\{`, 'gm');
                let im;
                while ((im = ifaceRe.exec(text)) !== null) {
                    const bodyStart = im.index + im[0].length - 1;
                    const bodyEnd = findMatchingBrace(text, bodyStart);
                    if (bodyEnd === -1) continue;
                    const body = text.slice(bodyStart, bodyEnd);
                    const inBody = methodRe.exec(body);
                    if (!inBody) continue;
                    const offset = bodyStart + inBody.index + inBody[0].lastIndexOf(methodName);
                    const before = text.slice(0, offset);
                    const line = before.split('\n').length - 1;
                    const col = offset - before.lastIndexOf('\n') - 1;
                    results.push({
                        uri,
                        className: iface,
                        position: new vscode.Position(line, col)
                    });
                }
            }
        } catch {}
    }));

    return results;
}

async function findInterfaceDeclarations(interfaceNames) {
    if (interfaceNames.length === 0) return [];
    const files = await vscode.workspace.findFiles(
        '**/*.php',
        '{**/vendor/**,**/var/**,**/node_modules/**,**/public/build/**}'
    );

    const results = [];
    await Promise.all(files.map(async uri => {
        try {
            const bytes = await vscode.workspace.fs.readFile(uri);
            const text = Buffer.from(bytes).toString('utf8');
            for (const iface of interfaceNames) {
                const escIface = iface.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const re = new RegExp(`\\binterface\\s+(${escIface})\\b`, 'gm');
                let m;
                while ((m = re.exec(text)) !== null) {
                    const offset = m.index + m[0].indexOf(m[1]);
                    const before = text.slice(0, offset);
                    const line = before.split('\n').length - 1;
                    const col = offset - before.lastIndexOf('\n') - 1;
                    results.push({
                        uri,
                        className: iface,
                        position: new vscode.Position(line, col)
                    });
                }
            }
        } catch {}
    }));

    return results;
}

async function findMethodImplementations(interfaceName, methodName) {
    const escIface = interfaceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escMethod = methodName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const classRe = new RegExp(
        `(?:class|trait)\\s+(\\w+)[^{]*\\bimplements\\b[^{]*\\b${escIface}\\b[^{]*\\{`,
        'gm'
    );
    const methodRe = new RegExp(
        `\\b(?:public|protected|private)?\\s*(?:static\\s+)?function\\s+${escMethod}\\s*\\(`,
        'm'
    );

    const files = await vscode.workspace.findFiles(
        '**/*.php',
        '{**/vendor/**,**/var/**,**/node_modules/**,**/public/build/**}'
    );

    const results = [];
    await Promise.all(files.map(async uri => {
        try {
            const bytes = await vscode.workspace.fs.readFile(uri);
            const text = Buffer.from(bytes).toString('utf8');
            let classMatch;
            const re = new RegExp(classRe.source, 'gm');
            while ((classMatch = re.exec(text)) !== null) {
                const bodyStart = classMatch.index + classMatch[0].length - 1;
                const bodyEnd = findMatchingBrace(text, bodyStart);
                if (bodyEnd === -1) continue;
                const body = text.slice(bodyStart, bodyEnd);
                const inBody = methodRe.exec(body);
                if (!inBody) continue;

                const offset = bodyStart + inBody.index + inBody[0].lastIndexOf(methodName);
                const before = text.slice(0, offset);
                const line = before.split('\n').length - 1;
                const col = offset - before.lastIndexOf('\n') - 1;
                results.push({
                    uri,
                    className: classMatch[1],
                    position: new vscode.Position(line, col)
                });
            }
        } catch {}
    }));

    return results;
}

function findMatchingBrace(text, openIdx) {
    let depth = 0;
    let inString = null;
    let inLineComment = false;
    let inBlockComment = false;
    for (let i = openIdx; i < text.length; i++) {
        const ch = text[i];
        const next = text[i + 1];
        if (inLineComment) { if (ch === '\n') inLineComment = false; continue; }
        if (inBlockComment) { if (ch === '*' && next === '/') { inBlockComment = false; i++; } continue; }
        if (inString) {
            if (ch === '\\') { i++; continue; }
            if (ch === inString) inString = null;
            continue;
        }
        if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
        if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
        if (ch === '#') { inLineComment = true; continue; }
        if (ch === '"' || ch === "'") { inString = ch; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) return i; }
    }
    return -1;
}

async function findImplementations(symbol) {
    const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = `(?:class|trait)\\s+(\\w+)[^{]*\\bimplements\\b[^{]*\\b${escaped}\\b`;

    const files = await vscode.workspace.findFiles(
        '**/*.php',
        '{**/vendor/**,**/var/**,**/node_modules/**,**/public/build/**}'
    );

    const results = [];

    await Promise.all(files.map(async uri => {
        try {
            const bytes = await vscode.workspace.fs.readFile(uri);
            const text = Buffer.from(bytes).toString('utf8');
            let match;
            const globalRe = new RegExp(pattern, 'gm');
            while ((match = globalRe.exec(text)) !== null) {
                const offset = match.index + match[0].indexOf(match[1]);
                const before = text.slice(0, offset);
                const line = before.split('\n').length - 1;
                const col = offset - before.lastIndexOf('\n') - 1;
                results.push({
                    uri,
                    className: match[1],
                    position: new vscode.Position(line, col)
                });
            }
        } catch {}
    }));

    return results;
}

async function openLocation(loc) {
    const doc = await vscode.workspace.openTextDocument(loc.uri);
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(loc.position, loc.position);
    editor.revealRange(
        new vscode.Range(loc.position, loc.position),
        vscode.TextEditorRevealType.InCenter
    );
}

function deactivate() {}

module.exports = { activate, deactivate };
