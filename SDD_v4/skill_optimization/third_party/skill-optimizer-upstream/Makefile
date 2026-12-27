TESTS := ../../../../tests/skill_optimization
.PHONY: eval package test clean

eval:
	python3 $(TESTS)/evals/skillsbench_style/harness.py --summary-json $(TESTS)/evals/skillsbench_style/summary_rerun.json

package:
	python3 scripts/package_skill.py

test:
	python3 -m unittest discover -s $(TESTS)

clean:
	rm -f $(TESTS)/evals/skillsbench_style/results_rerun.csv $(TESTS)/evals/skillsbench_style/summary_rerun.json
	rm -f dist/skill-optimizer.zip
