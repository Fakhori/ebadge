# E-Badge

Send pictures to round Bluetooth e-badges from Chrome or Edge, on a computer or an Android phone. Pictures are processed in the browser and go straight to the badge.

    npm start     # then open http://localhost:8787
    npm test

Live at https://inquid.github.io/ebadge/ (works on Android Chrome). There is nothing to install or build. Web Bluetooth needs HTTPS anywhere other than localhost, and isn't available in iPhone browsers.

## Using it

1. Charge the badge, unplug it, and close SuperBand on your phone.
2. Add the badge, choose a picture and frame it.
3. Pick a file size and send. Tick several badges to send to all of them, one after another.

Any picture Chrome can open works (JPG, PNG, WebP, AVIF, or the first frame of a GIF). It is cropped, resized to 240×240 and compressed to the best quality that fits the chosen size, or less if a selected badge is low on space.

## Sent history

Pictures you send are remembered in this browser (up to 40), so you can reuse or resend them. BG02 badges have no known way to list or delete their own pictures over Bluetooth, so the history shows what was sent, not what is on the badge now. Each upload adds a picture rather than replacing one.

## Supported badges

| Badge | Board | Firmware | Picture uploads |
|---|---|---|---|
| BG02 | LJ733_MB_V1.1 | V34062 | Same upload sequence confirmed on hardware |

To add a family, write a driver like `js/drivers/bg02.js` and list it in `js/drivers/index.js`. The app never touches firmware updates; keep it that way, since a bad one can brick a badge.

## Protocol references

- https://github.com/DynamicDevices/lcd-badge-ble (issue 2 has the capture of the official app)
- https://github.com/sarthax/superband-web-client-rnd-BG02
