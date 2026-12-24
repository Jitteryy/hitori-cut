#!/bin/bash
# usage: setup.sh clone|design|edge
set -e
export OLDPWD_JOB=$PWD
mkdir -p /mnt/w 2>/dev/null || true
W=$HOME/w; mkdir -p $W/bin $W/asr $W/mos; cd $W
HF=https://huggingface.co
get() { curl -sSfL --retry 5 --retry-all-errors --retry-delay 3 -o "$1" "$2"; }
big() { aria2c -q -x 16 -s 16 -k 8M --max-tries=8 --retry-wait=3 --allow-overwrite=true -d "$(dirname "$1")" -o "$(basename "$1")" "$2" || get "$1" "$2"; }
command -v aria2c >/dev/null || sudo apt-get install -y -qq aria2 >/dev/null 2>&1 || true
T0=$(date +%s)
( get a.tgz https://github.com/0xShug0/audio.cpp/releases/download/v0.9.9/audio-v0.9.9-bin-ubuntu-x64-cpu-portable.tar.gz
  echo "a5bd44b4b24f59fd2ad04f9ae9910c53ed6212cfda90ccdf045bad4fc2ad388f  a.tgz" | sha256sum -c --quiet
  tar -xzf a.tgz -C bin ) & P1=$!
( get asr/m.onnx $HF/istupakov/gigaam-v3-onnx/resolve/322c3b29492673eb7d0b434bfa9dfb8653e34d02/v3_ctc.int8.onnx
  echo "ceb61454e2e1a2dec5872cbac1de0fe0a4271d1148f6b26b5bda53ff30a12acd  asr/m.onnx" | sha256sum -c --quiet
  get mos/sig_bak_ovr.onnx https://raw.githubusercontent.com/microsoft/DNS-Challenge/master/DNSMOS/DNSMOS/sig_bak_ovr.onnx
  get mos/spk.onnx $HF/Wespeaker/wespeaker-voxceleb-resnet34-LM/resolve/main/voxceleb_resnet34_LM.onnx || true ) & P2=$!
( python3 -m pip install -q --disable-pip-version-check numpy onnxruntime kaldi-native-fbank imageio-ffmpeg >/dev/null 2>&1 ) & P3=$!
# judge tools, fetched in the background while the speech is being made
( SR=$HF/siriusfreak/qwen3-tts-12hz-1.7b-ru-stress-cf/resolve/c16b3af3db3095120efc1ebb73f6522442bcb3b1/meter; mkdir -p st
  get st/meter2.py $SR/meter2.py; get st/head.pt $SR/head.pt
  echo "f02ec38a3798a3253a31dc7c1820d9fb27e41572f7b41c3a4aff30dc36797fd9  st/meter2.py" | sha256sum -c --quiet || rm -f st/meter2.py
  echo "323ffe740d6dd27f5aff63f1d767c596650399a7e7d544a2937cdb51cec21253  st/head.pt" | sha256sum -c --quiet || rm -f st/head.pt
  sed -i 's/weights_only=False/weights_only=True/' st/meter2.py
  python3 -m venv --system-site-packages jv && jv/bin/pip install -q --disable-pip-version-check torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cpu
  jv/bin/pip install -q --disable-pip-version-check numpy onnxruntime 'transformers<5' huggingface_hub
  jv/bin/python $OLDPWD_JOB/job/judge.py fetch ) > judge_setup.log 2>&1 &
echo $! > judge.pid
R=$HF/siriusfreak/qwen3-tts-12hz-1.7b-ru-stress-cf/resolve/c16b3af3db3095120efc1ebb73f6522442bcb3b1; mkdir -p m/speech_tokenizer
for f in config.json generation_config.json merges.txt vocab.json tokenizer_config.json preprocessor_config.json speech_tokenizer/config.json speech_tokenizer/configuration.json speech_tokenizer/preprocessor_config.json; do get m/$f $R/$f; done
big m/model.safetensors $R/model.safetensors & P4=$!
big m/speech_tokenizer/model.safetensors $R/speech_tokenizer/model.safetensors & P5=$!
P6=; if [ "$1" = both ]; then big design.gguf $HF/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-TTS-12Hz-1.7B-VoiceDesign-GGUF/qwen3-tts-12hz-1.7b-voicedesign-bf16.gguf & P6=$!; fi
wait $P4; wait $P5; [ -z "$P6" ] || wait $P6
if [ "$1" = edge ] || [ "$2" = edge ]; then
  get edge.gguf $HF/amx-community/GigaEdge-TTS-GGUF/resolve/main/gigaedge-tts-f32.gguf
  mkdir -p ru; for f in yo.dict morph.dict; do get ru/$f $HF/ai-sage/GigaEdge-Models/resolve/main/tts/model/text/ru/$f || true; done
fi
wait $P1; wait $P2; wait $P3
echo "setup $(( $(date +%s) - T0 )) s"; ls -la $W | awk '{print $5,$9}'; find $W/bin -maxdepth 3 -type f -perm -u+x | head -20
