export default {
  title: 'Run Polka on a server',
  lead: 'For one computer, the desktop app is all you need. To open the same library on several devices, run Polka on your own Linux server.',
  labels: {
    install: 'Install and start',
    check: 'Check status',
    stop: 'Stop',
    start: 'Start',
    linger: 'Keep running after logout',
    remove: 'Remove service',
    tunnel: 'Open SSH tunnel',
    address: 'Address on your computer',
    key: 'Path to the key file',
    copy: 'Copy',
    copied: 'Copied',
    retry: 'Selected · Ctrl/Cmd+C',
  },
  sections: {
    server: [
      'Install Polka on Linux',
      'You need Linux x64 with glibc 2.36 or later, systemd --user, curl, unzip and sha256sum.',
      [
        'Sign in to the server as the user who will own the library. Run the installation command without sudo.',
        'The installer downloads the server, checks the SHA-256 checksum and starts Polka in the background. It shows the path to the key file.',
        'The default library folder is ~/.local/share/Polka/Library. Only one Polka process can open that folder. Several devices can connect to it.',
      ],
    ],
    service: [
      'Manage the service',
      'Polka starts when you sign in to Linux. Run these commands on the server as the same user.',
      [
        'Check the service with systemctl --user. The status active (running) means the server is running.',
        'To pause the server, stop the service. Use the start command when you need it again.',
        'If Polka needs to keep running after SSH logout and start at boot before you sign in, use loginctl enable-linger. This setting applies to all services for your user account.',
        'Removing the service turns off automatic startup. The program and library stay on disk.',
      ],
    ],
    remote: [
      'Open an SSH tunnel',
      'If you already use SSH to reach your server, you can use it to connect to Polka. Keep the server port off the public internet.',
      [
        'Replace user@host with your Linux username and server address, keeping the @ between them. Run the command on the computer you want to work from.',
        'While the tunnel is active, port 37842 on your computer connects to port 37841 on the server. Use the local address in this section to sign in.',
        'If you already have a private HTTPS reverse proxy on the server, you can point it to port 37841 at 127.0.0.1. In that case, use the proxy address.',
      ],
    ],
    login: [
      'Sign in to your library',
      'All devices use the same key. Anyone who can reach the server and has the key can read, edit and delete all your items. There are no separate accounts or passwords.',
      [
        'On the server, open access.key at the path shown by the installer and copy its entire contents. Keep the key private. The extension has a separate key, capture.key, which only allows additions.',
        'In a browser, open the tunnel address, paste the key into Access key and click Sign in. The browser remembers the key in your profile. On a shared computer, choose Settings → Sign out and close all Polka tabs.',
        'In the desktop app, choose Settings → Library → Connect to another library. Enter the same address and key, then click Connect. Your local library stays on this computer.',
      ],
    ],
    revoke: [
      'Replace the key',
      'Replacing the shared key revokes the old key on every device.',
      [
        'Save your edits and stop the Polka service on the server.',
        'Move access.key to a private folder outside the library. If someone else may have seen the key, move capture.key as well. Leave polka.sqlite and the files folder in place.',
        'Start the service. Polka creates new keys for the files you moved. Your cards and attachments stay in place.',
        'Sign in again in your browsers and reconnect your desktop apps. If you replaced capture.key, copy a fresh connection for the extension.',
      ],
    ],
    trouble: [
      'If you cannot connect',
      'Check the service, tunnel and key in that order.',
      [
        'If systemctl --user is unavailable, sign in directly as the user who installed Polka. Check that the systemd user manager is running for that account.',
        'If the service fails to start, check whether port 37841 is busy or another Polka process already has the library folder open.',
        'If the page fails to load, check your SSH connection and port 37842 on your computer. Reopen the tunnel after a disconnect.',
        'If the key is rejected, copy the contents of the current access.key on the server. The file path and the extension key cannot sign you in.',
      ],
    ],
  },
}
