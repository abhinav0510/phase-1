# Small helper image: age + rclone for the recovery kit (to B2), curl + jq for cloud-copy.sh.
FROM alpine:3.23
RUN apk add --no-cache age rclone jq curl
# No container runs this image between backups, so deploy.sh's clean-up skips images with this label.
LABEL sidana.keep=true
