#!/usr/bin/python3 -I
"""Install only a signed Chorono Editor DEB from the unprivileged editor's stdin."""

import base64
import binascii
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile

PACKAGE = "chorono-editor"
INSTALLER_DIR = Path("/opt/Chorono Editor/resources/update-assets")
MAX_ENVELOPE = 96 * 1024
MAX_PACKAGE = 4 * 1024 ** 3
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C", "DEBIAN_FRONTEND": "noninteractive"}
VERSION = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?")


def trusted_configuration():
    """Read packaged policy only from the fixed system-owned installation."""
    for path in (Path(__file__), INSTALLER_DIR / "trust.json", INSTALLER_DIR, *INSTALLER_DIR.parents):
        entry = path.lstat()
        is_file = path in (Path(__file__), INSTALLER_DIR / "trust.json")
        expected_type = stat.S_ISREG if is_file else stat.S_ISDIR
        if entry.st_uid != 0 or entry.st_mode & 0o022 or not expected_type(entry.st_mode):
            raise ValueError("Untrusted Chorono installer path.")
    if Path(__file__) != INSTALLER_DIR / "install-deb.py" or os.geteuid() != 0:
        raise ValueError("Use the system-installed Chorono update helper.")
    return json.loads((INSTALLER_DIR / "trust.json").read_text(encoding="utf-8"))


def read_header(stream, trust, directory, openssl="/usr/bin/openssl"):
    """Authenticate the bounded envelope and return version, digest, and byte size."""
    header = stream.readline(MAX_ENVELOPE + 1)
    if len(header) > MAX_ENVELOPE or not header.endswith(b"\n"):
        raise ValueError("Invalid update header.")
    envelope = json.loads(header)
    payload = envelope["payload"].encode("utf-8")
    signature = base64.b64decode(envelope["signature"], validate=True)
    if len(payload) > 12_288 or len(signature) != 64:
        raise ValueError("Invalid update signature size.")
    message, proof, public_key = (directory / name for name in ("payload", "signature", "public.der"))
    message.write_bytes(payload)
    proof.write_bytes(signature)
    for encoded in trust["publicKeys"]:
        public_key.write_bytes(base64.b64decode(encoded, validate=True))
        verified = subprocess.run(
            [openssl, "pkeyutl", "-verify", "-rawin", "-pubin", "-keyform", "DER",
             "-inkey", str(public_key), "-sigfile", str(proof), "-in", str(message)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=ENV,
        ).returncode == 0
        if verified:
            break
    else:
        raise ValueError("The update signature could not be verified.")

    release = json.loads(payload)
    version, channel = release["version"], release["channel"]
    if (release["schema"] != 1 or release["product"] != PACKAGE
            or release["target"] != "linux-x64" or trust["target"] != "linux-x64"
            or channel not in ("stable", "beta") or channel != trust["channel"]
            or len(version) > 80 or not VERSION.fullmatch(version)
            or (channel == "stable" and "-" in version)):
        raise ValueError("The release does not match this Ubuntu installation.")
    artifact = release["artifact"]
    digest = base64.b64decode(artifact["sha512"], validate=True)
    size = artifact["size"]
    if type(size) is not int or not 0 < size <= MAX_PACKAGE or len(digest) != 64:
        raise ValueError("Invalid Ubuntu update artifact.")
    return version, digest, size


def copy_verified_deb(stream, destination, digest, size):
    """Stage exact bytes in a private root-owned directory before dpkg can read them."""
    if shutil.disk_usage(destination.parent).free < size:
        raise ValueError("Free disk space before installing the Ubuntu update.")
    checksum = hashlib.sha512()
    remaining = size
    with destination.open("xb") as package:
        while remaining:
            chunk = stream.read(min(256 * 1024, remaining))
            if not chunk:
                raise ValueError("Incomplete Ubuntu update package.")
            package.write(chunk)
            checksum.update(chunk)
            remaining -= len(chunk)
    if stream.read(1) or checksum.digest() != digest:
        raise ValueError("The Ubuntu update package could not be verified.")


def install_deb(package, version):
    """Authenticate dpkg metadata and require a newer build of the installed package."""
    metadata = subprocess.check_output(
        ["/usr/bin/dpkg-deb", "--field", str(package), "Package", "Version", "Architecture"], env=ENV, text=True
    )
    fields = dict(line.split(": ", 1) for line in metadata.splitlines())
    expected = version.replace("-", "~")
    if (fields["Package"] != PACKAGE or fields["Architecture"] != "amd64"
            or not re.fullmatch(re.escape(expected) + r"(?:-[0-9A-Za-z.+~]+)?", fields["Version"])):
        raise ValueError("The DEB package metadata does not match the signed release.")
    status, installed = subprocess.check_output(
        ["/usr/bin/dpkg-query", "--show", "--showformat=${Status}\n${Version}", PACKAGE], env=ENV, text=True
    ).splitlines()
    if status != "install ok installed" or subprocess.run(
        ["/usr/bin/dpkg", "--compare-versions", fields["Version"], "gt", installed], env=ENV
    ).returncode != 0:
        raise ValueError("Install only a newer version of the system Chorono Editor package.")
    subprocess.run(["/usr/bin/dpkg", "--refuse-downgrade", "--install", str(package)], env=ENV, check=True)


def main():
    """Complete authorization, validation, and the native package transaction."""
    trust = trusted_configuration()
    with tempfile.TemporaryDirectory(prefix="chorono-update-", dir="/var/tmp") as directory:
        folder = Path(directory)
        version, digest, size = read_header(sys.stdin.buffer, trust, folder)
        package = folder / "chorono-editor.deb"
        copy_verified_deb(sys.stdin.buffer, package, digest, size)
        install_deb(package, version)


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError, binascii.Error) as error:
        print("Chorono update:", error, file=sys.stderr)
        sys.exit(1)
