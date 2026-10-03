# BAT — DOS batch scripts

## Local files

- `game/run.bat`: 328 bytes.
- `game/network.bat`: 2,037 bytes.

Both files are ASCII text with CRLF line endings. They contain commands, labels introduced by `:`, `goto` branches, `%IP%` variable expansion, and output redirection. DOSBox documents support for most DOS shell commands and batch-file variables. [DOSBox manual](https://www.dosbox.com/DOSBoxManual.html)

## Behavior observed in the source

`run.bat` displays a three-option menu. Its single-player branch changes to `D:` and runs `synd`; its network branch invokes `network`. The script relies on drives already being mounted.

`network.bat` offers hosting and joining. It runs `ipxnet startserver` or `IPXNET CONNECT %IP%`, then `netbios`, then changes to `D:` and runs `synd`. It uses `ASKECHO.COM` to generate `SetIP.bat`, which is loaded with `call setip`. It also reads `ExtIP.txt` and `ExtIP2.txt`; these files are absent from the host inventory.

The scripts contain descending `if errorlevel` checks. Preserve their order and verify command syntax against the intended DOSBox version when changing them. The `choice /C:123` spelling reflects the existing scripts, rather than an example of modern Windows syntax.

## Working with this format

Use a plain-text editor and retain the current ASCII encoding and CRLF line endings. Treat the source as instructions for a DOS-compatible shell; merely renaming it or running it with a Unix shell does not provide equivalent behavior.

DOSBox supplies `IPXNET` for IPX tunneling and describes running a NetBIOS helper after establishing the connection. This agrees with the sequence in the local network script. [DOSBox networking documentation](https://www.dosbox.com/DOSBoxManual.html)

These observations come from reading the scripts; their runtime behavior was not tested.
