# Small helper image for the recovery kit: age encrypts it, rclone copies it to B2.
FROM alpine:3.23
RUN apk add --no-cache age rclone jq
