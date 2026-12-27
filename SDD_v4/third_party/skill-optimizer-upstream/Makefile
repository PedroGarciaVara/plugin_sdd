.PHONY: eval package test clean

eval:
	python3 evals/skillsbench_style/harness.py --summary-json evals/skillsbench_style/summary_rerun.json

package:
	python3 scripts/package_skill.py

test:
	python3 -m unittest discover -s tests

clean:
	rm -f evals/skillsbench_style/results_rerun.csv evals/skillsbench_style/summary_rerun.json
	rm -f dist/skill-optimizer.zip
