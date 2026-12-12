// Run every maintenance job even when an earlier one fails, so a fault in one
// does not stall the others. Report the failures together once all have run.
export async function runMaintenanceJobs(jobs) {
  const failures=[];
  for(const [name,job] of Object.entries(jobs)){
    try { await job(); }
    catch(error) {
      console.error(`Scheduled ${name} failed, retrying on the next run`);
      failures.push(error);
    }
  }
  if(failures.length) throw new AggregateError(failures,'Scheduled maintenance failed');
}
