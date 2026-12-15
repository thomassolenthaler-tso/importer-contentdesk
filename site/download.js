const repository = window.CLEANER_REPOSITORY;
if (typeof repository === "string" && /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repository)) {
  const download = document.getElementById("download");
  download.href = `https://github.com/${repository}/releases/latest`;
  download.hidden = false;
  document.getElementById("download-note").textContent =
    "Im neuesten veröffentlichten Release die Datei „Import-File-Cleaner-…-Setup.exe“ herunterladen.";
}
