export function providerSummary(services?: ReadonlyArray<{id:string;status:string}>,stale?:boolean): {
 total:number; operational:number; degraded:number; outages:number; maintenance:number; unknown:number; valid:number;
};
