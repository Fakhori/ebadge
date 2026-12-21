# E-Badge

Send pictures and GIFs to round Bluetooth e-badges from Chrome or Edge, on a computer or an Android phone. Pictures are processed in the browser and go straight to the badge.

    npm start     # then open http://localhost:8787
    npm test

Live at https://inquid.github.io/ebadge/ (works on Android Chrome). There is nothing to install or build. Web Bluetooth needs HTTPS anywhere other than localhost, and isn't available in iPhone browsers.

## Using it

1. Charge the badge, unplug it, and close SuperBand on your phone.
2. Add the badge, choose a picture and frame it.
3. Pick a file size and send. Tick several badges to send to all of them, one after another.

Any picture Chrome can open works (JPG, PNG, WebP or AVIF). It is cropped, resized to 240×240 and compressed to the best quality that fits the chosen size, or less if a selected badge is low on space.

## GIFs and other animations

Drop in an animated GIF, WebP, AVIF or PNG and frame it like a picture. The browser converts it to what the official app sends: a silent 240×240 Motion JPEG AVI, up to 5 seconds long.

- **Smoothness** can be 3 (the official app's rate), 6 (the default) or 10 frames per second. 10 is experimental: it has played smoothly on one BG02, but makes the biggest files and may not suit every badge. Lower rates send faster.

- **Original speed** keeps the timing and stops after 5 seconds.
- **Whole animation** fits in the whole thing, so long GIFs play faster and very short ones play slower.

## Sent history

Pictures you send are remembered in this browser (up to 40), so you can reuse or resend them. BG02 badges have no known way to list or delete their own pictures over Bluetooth, so the history shows what was sent, not what is on the badge now. Each upload adds a picture rather than replacing one.

## Supported badges

| Badge | Board | Firmware | Picture uploads |
|---|---|---|---|
| BG02 | LJ733_MB_V1.1 | V34062 | Same upload sequence confirmed on hardware |

To add a family, write a driver like `js/drivers/bg02.js` and list it in `js/drivers/index.js`. The app never touches firmware updates; keep it that way, since a bad one can brick a badge.

Animations use upload type 1 instead of 2, as documented by the second reference below. Playback has been confirmed on a BG02.

## Protocol references

- https://github.com/DynamicDevices/lcd-badge-ble (issue 2 has the capture of the official app)
- https://github.com/sarthax/superband-web-client-rnd-BG02
