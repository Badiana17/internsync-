const { createApp } = require('./app');
const { checkDatabase } = require('./db');

const port = Number(process.env.PORT) || 3000;
const app = createApp({ checkDatabase });

// In Express 5, startup errors (e.g. "port already in use") are passed to
// this callback. Without the check, the server would print "listening" and quit.
app.listen(port, (err) => {
  if (err) {
    console.error(`Could not start the server on port ${port}: ${err.message}`);
    process.exit(1);
  }
  console.log(`InternSync API listening on http://localhost:${port}`);
});
