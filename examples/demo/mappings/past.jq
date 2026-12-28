# The invented past ends when it is asked for, so that the demo always has a last day.
def moved($by): fromdate + $by | todate;
(now | floor - . % 3600) as $end
| .data_version = ($end | tostring)
| .data.items |= map(($end - (.to | fromdate)) as $by
    | .from |= moved($by) | .to |= moved($by) | .points |= map(.at |= moved($by)))
