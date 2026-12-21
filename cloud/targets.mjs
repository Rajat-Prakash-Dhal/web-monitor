// Add only endpoints you own or have permission to check. Exact HTTPS URLs,
// no secrets, ports, query strings or redirects. Max 20; IDs must be stable.
// After editing, redeploy the monitor Worker. Removing a target pauses it.
export const targets=[
  {id:'github-status-api',name:'GitHub Status API',url:'https://www.githubstatus.com/api/v2/status.json'},
];
