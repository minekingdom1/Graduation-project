**How to run website:**

Simply open home.html in your browser.

Alternatively...

**To run the website, you need to run a private server. This simply requires python3 to be installed on the device and then you enter these commands in the terminal:**

This makes the terminal run off the directory to find the files you need. Simply replace the /Users/… with the location you have stored the html, css, and js files: cd /Users/nicholashan/Downloads/articles/2025

This runs the server: python3 -m http.server 8000

The input this into the address bar of your browser: http://localhost:8000/home.html

**Notes about website:**
Currently, I am using Overpass API to find locations of stores nearby. I chose this one as it is completely free and easy to use. A better alternative would be google places as it has access to more information. The main thing to note is that Overpass is not as good as goggle places, and is missing stores and information. If I were to build this for real, I would probably utilise google places and other better apis for it.
