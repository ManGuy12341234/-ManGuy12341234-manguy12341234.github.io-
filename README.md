# Critterscope

Point your camera at an animal and get its likely species, type, stats and traits, using your own Gemini API key.

## 1. Put it on GitHub Pages
1. Create a new **public** repository.
2. Choose **Add file > Upload files** and drag in every file from this folder (not the zip itself).
3. Go to **Settings > Pages**, choose **Deploy from a branch**, pick `main` and `/ (root)`, then Save.
4. After a minute or two, open `https://YOURNAME.github.io/REPO/` on your phone.

## 2. Add your key
Get one at https://aistudio.google.com/apikey, then tap **Settings** in the app and paste it.

**Never put the key in any file in the repository.** The app stores it only on your device.
Anyone using the app needs their own key. Photos are sent to Google; on the free tier Google may use
them to improve its products, so avoid photos with people or private things in them.

## 3. Turn it into an app
1. Go to https://www.pwabuilder.com and paste your GitHub Pages address.
2. Choose **Package for stores**, then Android (or another platform), and download it.
3. Keep the signing key file from the download somewhere safe, and never upload it to the repository.

Android may show a browser address bar in the packaged app. To remove it, the `assetlinks.json` file
from PWABuilder must be served at `https://YOURNAME.github.io/.well-known/assetlinks.json`.
That means it goes in a repository named `YOURNAME.github.io`, along with an empty file named `.nojekyll`.

## Using it
- Turn your phone sideways to get the camera on the left and the profile on the right.
- **SCAN** takes a photo. **Auto** scans by itself when you hold the camera steady, pauses after a match
  or 10 tries, and uses your API quota.
- Species results can be wrong. Never rely on them to decide whether an animal is safe to touch.
- When you change files, bump `critterscope-v8` in `sw.js`.

## Voice
The default voice is Kokoro, a free male narrator that runs on your phone, so it uses no Gemini quota.
The first use downloads about 90 MB (use Wi-Fi). Making the speech can take a while on older phones.

## Usage limit
Gemini limits are counted per Google Cloud project, so a new key in the same project does not reset them.
Daily limits reset at midnight Pacific time. Keep Auto off to save requests.

## Key not working?
Tap **Settings > Test key** to see Google's exact error. Create a fresh key in AI Studio if yours is old.
