FROM python:3.12-slim
WORKDIR /srv
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
COPY server/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Bake the LaMa model into the image so the first removal isn't slow.
ADD https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt /srv/models/big-lama.pt
ENV LAMA_MODEL_PATH=/srv/models/big-lama.pt DATA_DIR=/data PRODUCTS_FILE=/srv/products.json
COPY server/app ./app
COPY public/products/products.json /srv/products.json
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
