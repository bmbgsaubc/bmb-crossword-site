import importlib.util,json,tempfile,unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('publisher',Path(__file__).resolve().parents[1]/'tools/prepare_puzzle.py')
publisher=importlib.util.module_from_spec(spec);spec.loader.exec_module(publisher)
class Exports(unittest.TestCase):
 def fixture(self):return {'weekId':'test','title':'Test','rows':2,'cols':2,'layout':['CA','TO'],'solution':'CATO','clues':{'across':{'1A':'First clue','3A':'Second clue'},'down':{'1D':'Third clue','2D':'Fourth clue'}}}
 def test_masks_and_splits_key(self):
  public,row=publisher.prepare(self.fixture());self.assertEqual(public['layout'],['..','..']);self.assertNotIn('solution',public);self.assertEqual(row[5],'CATO')
 def test_rejects_answer_as_clue(self):
  master=self.fixture();master['clues']['across']['1A']='CA'
  with self.assertRaisesRegex(ValueError,'Finalize'):publisher.prepare(master)
 def test_rejects_missing_clue(self):
  master=self.fixture();del master['clues']['down']['2D']
  with self.assertRaisesRegex(ValueError,'Finalize'):publisher.prepare(master)
 def test_rejects_mismatched_key(self):
  master=self.fixture();master['solution']='WRNG'
  with self.assertRaisesRegex(ValueError,'differs'):publisher.prepare(master)
 def test_public_scan_catches_leak_and_id_mismatch(self):
  with tempfile.TemporaryDirectory() as temp:
   root=Path(temp);(root/'puzzles').mkdir();(root/'puzzles/test.json').write_text(json.dumps(self.fixture()))
   with self.assertRaises(ValueError):publisher.check_public(root)
   public,_=publisher.prepare(self.fixture());public['weekId']='other';(root/'puzzles/test.json').write_text(json.dumps(public))
   with self.assertRaisesRegex(ValueError,'weekId'):publisher.check_public(root)
if __name__=='__main__':unittest.main()
