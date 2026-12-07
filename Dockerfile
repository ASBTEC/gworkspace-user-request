# Packages the Node.js/clasp tooling used to lint, test, and push/deploy
# this Apps Script project. Apps Script code itself always executes on
# Google's infrastructure - it never runs "in" this container. The image
# just gives every developer (and CI) the exact same toolchain.
FROM node:20-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY . .

CMD ["npm", "test"]
