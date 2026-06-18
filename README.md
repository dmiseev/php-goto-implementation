# PHP Go to Implementation

PHPStorm-style `Go to Implementation` for VS Code — without LSP, just regex.

Jumps between PHP interfaces and their implementing classes (both directions), with method-level navigation.

## Behavior

Bind to `Cmd+Enter` (or anything). What it does depending on cursor position:

| Cursor on | Action |
|---|---|
| Interface name (`interface Foo`) | Open all `class X implements Foo` |
| Method inside an interface body | Open implementing method in concrete class |
| Method inside a class with `implements Bar` | Open the method declaration in `Bar` |
| Class name (`class Foo implements Bar`) | Open `interface Bar` |
| Anything else | Fallback to built-in `editor.action.revealDefinition` (works like `Cmd+B`) |

Multiple matches → QuickPick. Excludes `vendor/`, `var/`, `node_modules/`, `public/build/`.

## Install

### One-liner (latest release)

```bash
curl -fsSL https://raw.githubusercontent.com/dmiseev/php-goto-implementation/main/install.sh | bash
```

### Manual

1. Download the latest `.vsix` from [Releases](https://github.com/dmiseev/php-goto-implementation/releases).
2. Install:
   ```bash
   code --install-extension php-goto-implementation-*.vsix --force
   ```
3. Reload VS Code.

## Bind a key

In `keybindings.json`:

```json
{
    "key": "cmd+enter",
    "command": "phpGotoImpl.goToImplementation",
    "when": "editorTextFocus && editorLangId == 'php' && !findWidgetVisible && !suggestWidgetVisible"
}
```

## Build locally

```bash
npx @vscode/vsce package
code --install-extension php-goto-implementation-0.0.1.vsix --force
```

## Why this exists

Intelephense has `editor.action.goToImplementation` (interface → class). It does **not** have the reverse (class method → interface declaration). This extension covers both directions with a single keybinding.

## Logs

`View → Output → PHP Goto Impl` shows what the command sees on each invocation.

## License

MIT
