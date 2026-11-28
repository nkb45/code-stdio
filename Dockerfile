FROM node:20-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends g++ make \
    && groupadd --system studio \
    && useradd --system --gid studio --uid 10001 --create-home studio \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
COPY server.js ./
COPY public ./public
ENV NODE_ENV=production
ENV HOST=0.0.0.0
EXPOSE 10000
USER studio
CMD ["npm", "start"]
