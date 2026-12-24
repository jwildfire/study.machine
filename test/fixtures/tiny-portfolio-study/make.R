# Makes this folder: a very small study in the format study.portfolio/index/1.
# All of it is simulated, from the seed below; no real person, site or sponsor.
#
# Origin: sim.data 0.5.0 (commit 0dd5773f63411af83c1f7435bdfa8b41d8f64521), with
# two lab tests in place of its thirty to keep the files small. The tables are
# blinded and written by study.portfolio's own portfolio/run.R (commit de55cd7).
# From study.portfolio's top folder, with sim.data where its README says:
#
#   Rscript <this folder>/make.R <this folder>
#
# events.csv is not part of the format. It is sim.data's event log of the same
# run, for the test that compares this folder with what the log gives.
source("portfolio/run.R")
out <- commandArgs(trailingOnly = TRUE)[[1]]
raw_dir <- "studies/demo-301/workflows/1_raw"
sd <- load_sim_data(check_raw_copy(raw_dir)$commit)
labs <- data.frame(
  lab_panel = "CHEMISTRY PANEL", lab_name = c("Alanine Aminotransferase", "Glucose"),
  lb_unit = c("U/L", "mg/dL"), lb_lo = c(7, 70), lb_hi = c(40, 99), lb_side = "H", lb_dec = 0L,
  lb_min = c(3, 40), lb_max = 400, lb_graded = TRUE
)
run <- sd$ds_run(
  list(study_id = "tiny-study", n_participants = 4, n_sites = 2, start_dt = "2024-01-01", months = 3,
       enroll_months = 1, screen_fail_rate = 0.3, death_rate = 0.5),
  seed = 2, workflows = sd$ds_workflows(raw_dir), reference = list(lab_tests = labs)
)
snaps <- blind_tables(sd$ds_snapshots(run, c("2024-02-15", "2024-03-10")))$snapshots
log <- sd$ds_event_log(run)
write_text(table_csv(log[log$event_dt <= as.Date("2024-03-10"), ]), file.path(out, "events.csv"))
sd$ds_close(run)

snapshots <- lapply(names(snaps), function(d) {
  dir <- file.path(out, "snapshots", d, "1_raw")
  dir.create(dir, recursive = TRUE, showWarnings = FALSE)
  tables <- lapply(sort_c(names(snaps[[d]])), function(t) {
    csv <- table_csv(snaps[[d]][[t]])
    write_text(csv, file.path(dir, paste0(t, ".csv")))
    list(id = t, file = paste0(t, ".csv"), label = t, rows = nrow(snaps[[d]][[t]]),
         columns = as.list(names(snaps[[d]][[t]])), bytes = nchar(enc2utf8(csv), "bytes"), sha256 = sha256_text(csv))
  })
  list(date = d, folders = list(list(id = "raw", path = "1_raw", label = "1 Raw", tables = tables)))
})
write_text(as.character(jsonlite::toJSON(list(
  format = "study.portfolio/index/1", study_id = "tiny-study", name = "Tiny study",
  source = list(note = "Simulated with sim.data 0.5.0, seed 2; treatment arms are shown as Blinded."),
  snapshots = snapshots
), auto_unbox = TRUE)), file.path(out, "index.json"))
