"""Run only the official Windows subscription login in its own process group.

The CLI opens the default browser via a child process. Limit this group to the
launcher, the optional bundled cmd wrapper, and the CLI. IRIS opens the URL in a
private window outside this group. The login and callback stay with the CLI.
"""
import ctypes as ct
import os
import subprocess
import sys
from ctypes import wintypes as wt
from pathlib import Path


class BasicLimits(ct.Structure):
    _fields_ = [
        ("process_time", ct.c_int64), ("job_time", ct.c_int64), ("flags", wt.DWORD),
        ("min_working_set", ct.c_size_t), ("max_working_set", ct.c_size_t),
        ("process_count", wt.DWORD), ("affinity", ct.c_size_t),
        ("priority", wt.DWORD), ("scheduling", wt.DWORD),
    ]


class ExtendedLimits(ct.Structure):
    _fields_ = [
        ("basic", BasicLimits), ("io", ct.c_uint64 * 6), ("memory", ct.c_size_t * 4),
    ]


def restrict_children(count):
    kernel = ct.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = wt.HANDLE
    kernel.CreateJobObjectW.argtypes = [wt.LPVOID, wt.LPCWSTR]
    kernel.SetInformationJobObject.argtypes = [wt.HANDLE, ct.c_int, wt.LPVOID, wt.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [wt.HANDLE, wt.HANDLE]
    kernel.GetCurrentProcess.restype = wt.HANDLE
    # An unnamed, non-inheritable handle. Closing the launcher closes only this job.
    job = kernel.CreateJobObjectW(None, None)
    info = ExtendedLimits()
    info.basic.flags = 0x8 | 0x2000  # ACTIVE_PROCESS | KILL_ON_JOB_CLOSE
    info.basic.process_count = count
    if not (job and kernel.SetInformationJobObject(job, 9, ct.byref(info), ct.sizeof(info))
            and kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess())):
        raise OSError("Could not isolate the login process")


def main():
    cli = Path(sys.argv[1])
    if not cli.is_absolute() or not cli.is_file():
        return 125
    if cli.name.lower() == "claude.cmd":
        shell = Path(os.environ["SystemRoot"]) / "System32" / "cmd.exe"
        if any(c in str(cli) for c in '"%\r\n'):
            return 125
        command = f'"{shell}" /d /s /c ""{cli}" auth login --claudeai"'
        restrict_children(3)
    elif cli.name.lower() == "claude.exe":
        command = [str(cli), "auth", "login", "--claudeai"]
        restrict_children(2)
    else:
        return 125
    return subprocess.call(command, stdin=sys.stdin, stdout=sys.stdout, stderr=sys.stderr,
                           creationflags=subprocess.CREATE_NO_WINDOW)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, IndexError):
        sys.exit(125)
