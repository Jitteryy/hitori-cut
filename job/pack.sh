#!/bin/bash
set -e
cd $HOME/w/out && tar -czf ../o.tgz . && cd .. && openssl enc -aes-256-cbc -pbkdf2 -salt -in o.tgz -out "$GITHUB_WORKSPACE/out.enc" -pass env:AD_KEY && ls -la "$GITHUB_WORKSPACE/out.enc" | awk '{print $5}'
