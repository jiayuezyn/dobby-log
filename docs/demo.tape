# VHS tape: records docs/demo.gif (the README's 30-second demo).
# Record with:  vhs docs/demo.tape   (from a clone, needs https://github.com/charmbracelet/vhs)
# Uses --demo data only. Never runs --install, so nothing touches ~/.claude.
Output docs/demo.gif

Set FontSize 18
Set Width 1100
Set Height 640
Set Shell sh
Set Prompt "❯ "
Set Theme { "name": "Dracula", "black": "#282a36", "red": "#ff5555", "green": "#50fa7b", "yellow": "#f1fa8c", "blue": "#6272a4", "magenta": "#ff79c6", "cyan": "#8be9fd", "white": "#f8f8f2", "brightBlack": "#6272a4" }

Type "sh scripts/dlog init --owner JY --coach drill --domain engineering --demo"
Enter
Sleep 2s

Type 'sh scripts/dlog "Ship dark mode" --status done --what "toggle + persisted pref" --why "3 requests open" --next "check contrast" --agent me --rebuild'
Enter
Sleep 1.5s

Type 'sh scripts/dlog "Cart bug" --status blocked --what "repro fails" --next "ask QA" --agent me'
Enter
Sleep 1.5s

Type "sh scripts/dlog where"
Enter
Sleep 2s

Type "sh scripts/dlog digest"
Enter
Sleep 3s

Type "sh scripts/dlog weekly --no-save"
Enter
Sleep 3s

Type "python3 scripts/build_dashboard.py dashboard/dobby-viewer.html"
Enter
Sleep 2s

Type "open dashboard/dobby-viewer.html"
Enter
Sleep 4s

Hide
Type "clear"
Enter
Show

Sleep 1s
