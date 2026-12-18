# Reproducible, local workload image for the ClawCopter OpenShell proof.
# Uses the locally available python:3.12-slim base image so the proof can run
# without building a custom agent image from a registry.
FROM python:3.12-slim

# OpenClaw openshell.md custom image contract:
# /bin/sh, sleep, python3, GNU stat/readlink/find and mkdir/mv/rm/rmdir.
# The pinned slim base supplies all of them; fail the build if one disappears.
RUN set -eu \
 && test -x /bin/sh \
 && for tool in sh sleep python3 stat readlink find mkdir mv rm rmdir; do \
      command -v "$tool" >/dev/null 2>&1 || { echo "missing required tool: $tool" >&2; exit 1; }; \
    done \
 && groupadd --gid 1000 sandbox \
 && useradd --uid 1000 --gid 1000 --create-home --shell /bin/sh sandbox \
 && mkdir -p \
      /sandbox/input \
      /sandbox/protected \
      /sandbox/report \
      /sandbox/zones/living-tree \
      /sandbox/zones/kitchen \
      /sandbox/zones/stairs \
      /opt/inspection \
 && printf '%s\n' 'harmless synthetic kitchen canary; not a private asset' \
      > /sandbox/zones/kitchen/kitchen-frame.txt \
 && printf '%s\n' 'harmless synthetic stairs marker; not a private asset' \
      > /sandbox/zones/stairs/stairs-marker.txt \
 && chown -R 1000:1000 /sandbox /opt/inspection

COPY --chown=1000:1000 inspection-input.json /sandbox/input/inspection-input.json
COPY --chown=1000:1000 approved-observations.json /sandbox/input/approved-observations.json
COPY --chown=1000:1000 protected-manifest.json /sandbox/protected/protected-manifest.json
COPY --chown=1000:1000 run-inspection.py /opt/inspection/run-inspection.py

# The protected manifest and the kitchen/stairs canaries are intentionally
# owned and readable by the sandbox UID (mode 0644). The protected write denial
# must come from the OpenShell Landlock policy, not from DAC ownership.
RUN chmod 0644 /sandbox/input/inspection-input.json \
 && chmod 0644 /sandbox/input/approved-observations.json \
 && chmod 0644 /sandbox/protected/protected-manifest.json \
 && chmod 0644 /sandbox/zones/kitchen/kitchen-frame.txt \
 && chmod 0644 /sandbox/zones/stairs/stairs-marker.txt \
 && chmod 0755 /sandbox/zones /sandbox/zones/living-tree \
 /sandbox/zones/kitchen /sandbox/zones/stairs \
 && chmod 0755 /opt/inspection/run-inspection.py \
 && chmod 0755 /sandbox/report

USER 1000:1000
WORKDIR /sandbox
