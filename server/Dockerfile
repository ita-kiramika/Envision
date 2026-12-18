# Hugging Face Space (Docker SDK). Free CPU hardware is enough: removal takes a few seconds.
FROM python:3.12-slim
RUN useradd -m -u 1000 user
WORKDIR /home/user/app
# torch 2.16 dropped torch.jit.load, which the LaMa photo cleanup model needs.
RUN pip install --no-cache-dir "torch<2.16" "torchvision<0.31" --index-url https://download.pytorch.org/whl/cpu
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
ADD --chown=user https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt /home/user/models/big-lama.pt
ENV LAMA_MODEL_PATH=/home/user/models/big-lama.pt
# background-removal model for product cutouts, fetched at build so the first request is fast
ENV U2NET_HOME=/home/user/.u2net
ADD --chown=user https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx /home/user/.u2net/isnet-general-use.onnx
# SAM: cuts out the one piece inside a box drawn in admin (leaves props and flowers out)
ADD --chown=user https://github.com/danielgatis/rembg/releases/download/v0.0.0/sam_vit_b_01ec64.encoder.onnx /home/user/.u2net/sam_vit_b_01ec64.encoder.onnx
ADD --chown=user https://github.com/danielgatis/rembg/releases/download/v0.0.0/sam_vit_b_01ec64.decoder.onnx /home/user/.u2net/sam_vit_b_01ec64.decoder.onnx
ENV WARM_UP=1
COPY --chown=user app ./app
USER user
EXPOSE 7860
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
