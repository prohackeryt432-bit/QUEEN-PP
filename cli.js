#!/usr/bin/env node
'use strict';
const Mflixlk = require('./index');

const [command, ...args] = process.argv.slice(2);
const scraper = new Mflixlk();

(async () => {
  if (command === 'search') {
    const result = await scraper.search(args.join(' '));
    console.log(JSON.stringify(result, null, 2));
  } else if (command === 'info') {
    const result = await scraper.info(args[0]);
    console.log(JSON.stringify(result, null, 2));
  } else if (command === 'downloads') {
    const result = await scraper.downloads(args[0]);
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('MFLIXLK Scraper (Node.js >= 18)\n\nUsage:\n  node cli.js search "labyrinth"\n  node cli.js info "https://www.mflixlk.com/YYYY/MM/post.html"\n  node cli.js downloads "https://www.mflixlk.com/YYYY/MM/post.html"');
  }
})().catch(error => {
  console.error(`MFLIXLK ERROR: ${error.message}`);
  if (error.status) console.error(`HTTP STATUS: ${error.status}`);
  process.exitCode = 1;
});
