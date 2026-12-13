#!/usr/bin/env bash
# GitHub refuses a whole workflow file when a job calls another workflow that asks for a
# permission the job does not grant, and only says so once it is pushed. Needs ruby.
cd "$(dirname "$0")/../.." || exit 1
ruby -ryaml - <<'R'
LEVELS = { nil => 0, "none" => 0, "read" => 1, "write" => 2 }
calls = failed = 0
Dir[".github/workflows/*.yml"].sort.each do |file|
  caller = YAML.load_file(file)
  caller["jobs"].each do |name, job|
    next unless job["uses"].to_s.start_with?("./")
    calls += 1
    granted = job["permissions"] || caller["permissions"] || {}
    callee = YAML.load_file(job["uses"])
    asks = [["the workflow", callee["permissions"]]] + callee["jobs"].map { |n, j| ["job #{n}", j["permissions"]] }
    asks.each do |who, wanted|
      (wanted || {}).each do |scope, level|
        next if LEVELS.fetch(level) <= LEVELS.fetch(granted[scope])
        failed += 1
        puts "FAIL #{file} job #{name} calls #{job["uses"]}: #{who} asks for #{scope}: #{level}, granted #{granted[scope] || "none"}"
      end
    end
  end
end
abort "FAIL found no calls to check" if calls.zero?
exit 1 if failed > 0
puts "ok   #{calls} calls grant what the called workflow asks for"
R
