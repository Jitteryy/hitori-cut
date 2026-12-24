#!/bin/bash
# waits for the background install, then judges
for i in $(seq 120); do kill -0 $(cat $HOME/w/judge.pid) 2>/dev/null || break; sleep 1; done
unset AD_KEY; $HOME/w/jv/bin/python job/judge.py 2>&1 | grep -v Warning | tail -20
grep -i 'error' $HOME/w/judge_setup.log | cut -c1-200 | head -5
exit 0
