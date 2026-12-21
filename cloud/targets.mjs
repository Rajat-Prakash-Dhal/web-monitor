// Add only endpoints you own or have permission to check. Exact HTTPS URLs,
// no secrets, ports, query strings or redirects. Max 20; IDs must be stable.
// After editing, redeploy the monitor Worker. Removing a target pauses it.
// V2.5: the temporary github-status-api independent probe is retired.
// The six official provider feeds are configured separately in core.mjs.
// When your real portfolio is deployed, uncomment and edit the entry below.
// Keep the stable "portfolio" ID to activate the live report in Analytics.
export const targets=[
  // {id:'portfolio',name:'My Portfolio',url:'https://your-owned-domain.com/'},
];
