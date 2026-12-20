# Multi-stage build shared by both single-page apps.
# Build with --build-arg APP=customer or --build-arg APP=driver.
FROM node:24-alpine AS build

WORKDIR /app

ARG APP=customer
ARG VITE_APP_NAME=BhejoDost
ARG VITE_API_URL=http://localhost:4000
ARG VITE_SOCKET_URL=
ARG VITE_OTHER_APP_URL=

# Vite only exposes VITE_* variables that exist in the build process env.
ENV VITE_APP_NAME=$VITE_APP_NAME
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_SOCKET_URL=$VITE_SOCKET_URL
ENV VITE_OTHER_APP_URL=$VITE_OTHER_APP_URL

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && npm cache clean --force

COPY . .
RUN npm run build:${APP}

FROM nginx:1.27-alpine

ARG APP=customer
COPY --from=build /app/dist/${APP} /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
