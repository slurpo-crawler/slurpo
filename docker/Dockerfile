# The slim Slurpo image: the command line without a browser.
# Build from the repository root:
#   docker build -f docker/Dockerfile -t slurpo:dev .
# Use:
#   docker run --rm -v "$PWD:/project" slurpo:dev validate

FROM node:24-slim AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /opt/slurpo
COPY --from=build /build/node_modules ./node_modules
COPY --from=build /build/dist ./dist
COPY package.json LICENSE NOTICE ./
COPY bin ./bin
COPY schema ./schema
RUN ln -s /opt/slurpo/bin/slurpo.js /usr/local/bin/slurpo && chmod +x /opt/slurpo/bin/slurpo.js

# Run as the unprivileged user that the Node image provides.
USER node
WORKDIR /project
ENTRYPOINT ["slurpo"]
CMD ["--help"]
