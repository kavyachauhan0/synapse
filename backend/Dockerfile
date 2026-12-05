FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
RUN npm ci --omit=dev --workspace=backend --include-workspace-root=false --no-fund && npm cache clean --force
COPY backend ./backend
RUN mkdir -p /app/data/uploads && chown -R node:node /app/data
USER node
ENV HOST=0.0.0.0 PORT=5000 DATA_DIR=/app/data
EXPOSE 5000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:5000/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "backend/src/server.js"]
