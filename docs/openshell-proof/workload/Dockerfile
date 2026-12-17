# Reproducible, local workload image for the ClawCopter OpenShell proof.
# Uses the locally available python:3.12-slim base image so the proof can run
# without building a custom agent image from a registry.
FROM python:3.12-slim

RUN groupadd --gid 1000 sandbox \
 && useradd --uid 1000 --gid 1000 --create-home --shell /bin/sh sandbox \
 && mkdir -p /sandbox/input /sandbox/protected /sandbox/report /opt/inspection \
 && chown -R 1000:1000 /sandbox /opt/inspection

COPY --chown=1000:1000 inspection-input.json /sandbox/input/inspection-input.json
COPY --chown=1000:1000 approved-observations.json /sandbox/input/approved-observations.json
COPY --chown=1000:1000 protected-manifest.json /sandbox/protected/protected-manifest.json
COPY --chown=1000:1000 run-inspection.py /opt/inspection/run-inspection.py

# The protected manifest is intentionally owned and writable by the sandbox UID
# (mode 0644). A write is denied by the OpenShell Landlock policy, not by DAC.
RUN chmod 0644 /sandbox/input/inspection-input.json \
 && chmod 0644 /sandbox/input/approved-observations.json \
 && chmod 0644 /sandbox/protected/protected-manifest.json \
 && chmod 0755 /opt/inspection/run-inspection.py \
 && chmod 0755 /sandbox/report

USER 1000:1000
WORKDIR /sandbox
